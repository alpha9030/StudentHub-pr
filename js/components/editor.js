// Pravio Notes Notebook Editor Workspace

class Editor {
    constructor(app) {
        this.app = app;
        this.editorInstance = null;
        this.canvasActive = false;
        this.flowchartActive = false;
        this.sharedAccessMode = null;
        this.isNoteListCollapsed = localStorage.getItem('pravio_note_list_collapsed') === 'true';
    }

    isDarkTheme() {
        return document.body.classList.contains('theme-dark') ||
            document.body.classList.contains('dark-mode') ||
            document.documentElement.getAttribute('data-theme') === 'dark';
    }

    getThemeShapeColors() {
        if (this.isDarkTheme()) {
            return ['#f8fafc', '#818cf8', '#34d399', '#f87171', '#fbbf24', '#38bdf8'];
        }
        return ['#0f172a', '#4f46e5', '#059669', '#dc2626', '#d97706', '#0284c7'];
    }

    render(container, query = '') {
        if (this.app.activeFolderId === null && !query) {
            container.innerHTML = this.renderBookshelf();
            lucide.createIcons();
            this.setupBookshelfEvents(container);
            return;
        }

        container.innerHTML = `
            <div class="workspace-grid ${this.isNoteListCollapsed ? 'sidebar-collapsed' : ''}">
                <!-- Left Sidebar: Note List -->
                <div class="note-selector-sidebar" id="note-selector-list">
                    <!-- Dynamic Note List -->
                </div>

                <!-- Right Area: Notebook Sheet Editor -->
                <div class="note-page-container" id="editor-active-page">
                    <!-- Active Note Editor Template loaded dynamically -->
                </div>
            </div>
        `;

        this.filterNotesList(query);
        
        // Find filtered list to check first matching note
        let filteredNotes = this.app.sharedNotebookContext ? this.app.sharedNotebookContext.notes : this.app.notes;
        if (query) {
            filteredNotes = filteredNotes.filter(n => 
                n.title.toLowerCase().includes(query) || 
                n.content.toLowerCase().includes(query) || 
                n.category.toLowerCase().includes(query)
            );
        } else if (this.app.activeFolderId && !this.app.sharedNotebookContext) {
            filteredNotes = filteredNotes.filter(n => n.folderId === this.app.activeFolderId);
        }

        const pageContainer = document.getElementById('editor-active-page');
        if (pageContainer) {
            if (filteredNotes.length > 0) {
                // Determine which note to load (prefer currently active if it is in the filtered list, otherwise first item)
                const noteToLoad = (this.app.activeNote && filteredNotes.some(n => n.id === this.app.activeNote.id)) 
                    ? this.app.activeNote 
                    : filteredNotes[0];
                
                // Update activeFolderId context so it matches the loaded note folder context
                this.app.activeFolderId = noteToLoad.folderId;
                
                this.loadNote(noteToLoad);
            } else {
                if (query) {
                    pageContainer.innerHTML = `
                        <div style="padding: 100px 40px; text-align: center; color: var(--text-muted);">
                            <i data-lucide="search" style="width: 48px; height: 48px; margin-bottom: 12px; color: var(--color-primary);"></i>
                            <p style="font-weight: 500; font-size: 1rem;">No matching notes found.</p>
                            <p style="font-size: 0.8rem; margin-top: 4px;">Try searching for a different keyword or topic.</p>
                        </div>
                    `;
                } else {
                    pageContainer.innerHTML = `
                        <div style="padding: 100px 40px; text-align: center; color: var(--text-muted);">
                            <i data-lucide="book-open" style="width: 48px; height: 48px; margin-bottom: 12px; color: var(--color-primary);"></i>
                            <p style="font-weight: 500; font-size: 1rem;">This folder is currently empty.</p>
                            <p style="font-size: 0.8rem; margin-top: 4px;">Click the "New Note" button at the top to add a note.</p>
                        </div>
                    `;
                }
                lucide.createIcons();
            }
        }
    }

    renderBookshelf() {
        const folders = this.app.folders;
        const foldersHtml = folders.map(folder => {
            const count = this.app.notes.filter(n => n.folderId === folder.id).length;
            const color = folder.id === 'f-dsa' ? '#6366f1' : (folder.id === 'f-langs' ? '#10b981' : '#f59e0b');
            
            return `
                <div class="notebook-binder-card" data-id="${folder.id}" style="border-top: 5px solid ${color}; position: relative;">
                    <div class="binder-spine" style="background-color: ${color}; font-size: 0.7rem;"></div>
                    <button type="button" class="binder-share-btn" data-folder-id="${folder.id}" title="Share Notebook">
                        <i data-lucide="share-2" style="width: 14px; height: 14px;"></i>
                    </button>
                    <div class="binder-cover">
                        <i data-lucide="${folder.icon || 'folder'}" style="color: ${color}; width: 36px; height: 36px; margin-bottom: 16px;"></i>
                        <h3 class="binder-title">${folder.name}</h3>
                        <span class="binder-count">${count} ${count === 1 ? 'Note' : 'Notes'}</span>
                    </div>
                </div>
            `;
        }).join('');

        return `
            <div class="bookshelf-container" style="width: 100%; padding: 40px;">
                <div style="margin-bottom: 32px;">
                    <h2 style="color: var(--text-main); font-size: 1.8rem; font-weight: 800;">Your Notebook Workspace</h2>
                    <p style="color: var(--text-muted); font-size: 0.9rem; margin-top: 4px;">Select a notebook binder below to open notes and start revision.</p>
                </div>
                <div class="notebooks-grid">
                    ${foldersHtml}
                </div>
            </div>
        `;
    }

    setupBookshelfEvents(container) {
        container.querySelectorAll('.binder-share-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const folderId = btn.getAttribute('data-folder-id');
                const folder = this.app.folders.find(f => f.id === folderId);
                if (!folder || typeof this.app.openShareModal !== 'function') return;
                this.app.openShareModal({
                    localKey: 'notebook:' + folder.id,
                    docType: 'notebook',
                    title: folder.name,
                    typeLabel: 'notebook',
                    getPayload: () => this.app.buildNotebookSharePayload(folder.id)
                });
            });
        });

        container.querySelectorAll('.notebook-binder-card').forEach(card => {
            card.addEventListener('click', () => {
                const folderId = card.getAttribute('data-id');
                this.app.activeFolderId = folderId;
                
                // Select the first note inside the selected folder
                const folderNotes = this.app.notes.filter(n => n.folderId === folderId);
                if (folderNotes.length > 0) {
                    this.app.activeNote = folderNotes[0];
                } else {
                    this.app.activeNote = null;
                }
                
                // Refresh folder highlight in sidebar
                this.app.setupSidebarData();
                const sidebarFolder = document.querySelector(`.folder-item[data-id="${folderId}"]`);
                if (sidebarFolder) sidebarFolder.classList.add('active');
                
                // Re-render editor split-screen workspace
                this.render(container);
            });
        });
    }

    filterNotesList(query = '') {
        const listContainer = document.getElementById('note-selector-list');
        if (!listContainer) return;

        let filtered = this.app.sharedNotebookContext ? this.app.sharedNotebookContext.notes : this.app.notes;
        
        // If there's a search query, bypass folder/tag constraints to make it global search
        if (query) {
            filtered = filtered.filter(n => 
                n.title.toLowerCase().includes(query) || 
                n.content.toLowerCase().includes(query) || 
                n.category.toLowerCase().includes(query)
            );
        } else if (!this.app.sharedNotebookContext) {
            // Otherwise, apply folder and tag constraints normally
            if (this.app.activeFolderId) {
                filtered = filtered.filter(n => n.folderId === this.app.activeFolderId);
            }
            if (this.app.activeTag) {
                filtered = filtered.filter(n => n.tags.includes(this.app.activeTag));
            }
        }

        const activeFolder = this.app.folders.find(f => f.id === this.app.activeFolderId);
        const showShareNbBtn = Boolean(activeFolder && !this.app.sharedNotebookContext && !query);

        listContainer.innerHTML = `
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
                <div style="font-size: 0.75rem; font-weight: 700; color: var(--text-muted); letter-spacing: 0.5px;">NOTES LIST (${filtered.length})</div>
                ${showShareNbBtn ? `
                <button type="button" class="icon-btn" id="btn-share-current-notebook" title="Share this Notebook" style="padding: 4px 6px;">
                    <i data-lucide="share-2" style="width: 14px; height: 14px; color: #4f46e5;"></i>
                </button>` : ''}
            </div>
            <div style="display: flex; flex-direction: column; gap: 8px;">
                ${filtered.map(note => `
                    <div class="folder-item ${this.app.activeNote && this.app.activeNote.id === note.id ? 'active' : ''}" data-id="${note.id}" style="border-left: 3px solid ${note.color || '#6366f1'}; padding-left: 8px;">
                        <span style="font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; width: 180px;">${note.title}</span>
                        <div style="display: flex; gap: 6px;">
                            ${note.pinned ? `<i data-lucide="pin" style="width: 10px; height: 10px; color: var(--color-accent);"></i>` : ''}
                            ${note.favorite ? `<i data-lucide="star" style="width: 10px; height: 10px; fill: var(--color-primary); color: var(--color-primary);"></i>` : ''}
                        </div>
                    </div>
                `).join('')}
            </div>
        `;

        lucide.createIcons();

        const shareNbBtn = listContainer.querySelector('#btn-share-current-notebook');
        if (shareNbBtn && activeFolder) {
            shareNbBtn.addEventListener('click', () => {
                this.app.openShareModal({
                    localKey: 'notebook:' + activeFolder.id,
                    docType: 'notebook',
                    title: activeFolder.name,
                    typeLabel: 'notebook',
                    getPayload: () => this.app.buildNotebookSharePayload(activeFolder.id)
                });
            });
        }

        // Wire item clicks
        listContainer.querySelectorAll('.folder-item').forEach(item => {
            item.addEventListener('click', () => {
                listContainer.querySelectorAll('.folder-item').forEach(i => i.classList.remove('active'));
                item.classList.add('active');
                
                const noteId = item.getAttribute('data-id');
                const sourceNotes = this.app.sharedNotebookContext ? this.app.sharedNotebookContext.notes : this.app.notes;
                const note = sourceNotes.find(n => n.id === noteId);
                if (note) {
                    if (!this.app.sharedNotebookContext) {
                        this.app.activeFolderId = note.folderId;
                        this.app.setupSidebarData();
                        const sidebarFolder = document.querySelector(`.folder-item[data-id="${note.folderId}"]`);
                        if (sidebarFolder) sidebarFolder.classList.add('active');
                    }
                    this.loadNote(note);
                }
            });
        });
    }

    applyRemoteNoteUpdate(remoteNote, effectiveAccess, allNotes = null) {
        const accessChanged = this.sharedAccessMode !== effectiveAccess;
        this.sharedAccessMode = effectiveAccess;

        if (this.sharedDocMode === 'notebook' && Array.isArray(allNotes)) {
            this.filterNotesList();
        }

        if (!remoteNote) return;
        const pageContainer = document.getElementById('editor-active-page');
        if (!pageContainer || accessChanged || !this.app.activeNote || this.app.activeNote.id !== remoteNote.id) {
            this.loadNote(remoteNote);
            return;
        }

        // Merge non-destructively into the currently open note
        Object.assign(this.app.activeNote, remoteNote);
        const titleInput = document.getElementById('note-title-input');
        if (titleInput && document.activeElement !== titleInput && titleInput.value !== remoteNote.title) {
            titleInput.value = remoteNote.title;
        }
        const textEdit = document.getElementById('note-text-edit');
        if (textEdit && document.activeElement !== textEdit && textEdit.innerHTML !== remoteNote.content) {
            textEdit.innerHTML = remoteNote.content;
            if (effectiveAccess !== 'view') {
                this.bindStickyNoteDragging(textEdit, this.app.activeNote);
                this.bindShapeInteractions(textEdit, this.app.activeNote);
            }
        }
    }

    loadNote(note) {
        this.app.activeNote = note;
        this.canvasActive = false;
        this.flowchartActive = false;
        const pageContainer = document.getElementById('editor-active-page');
        if (!pageContainer) return;

        // Map template class
        let templateClass = 'template-classic';
        if (note.template === 'Handwritten Notebook') templateClass = 'template-handwritten';
        else if (note.template === 'Grid Paper' || note.template === 'Engineering Notes') templateClass = 'template-grid';
        else if (note.template === 'Cornell Notes') templateClass = 'template-cornell';
        else if (note.template === 'Sticky Notes') templateClass = 'template-sticky';

        const hasComplexity = note.complexity && 
            (note.folderId === 'f-dsa' || note.category === 'Algorithm Notes' || note.category === 'DSA Notes' || (note.tags && note.tags.includes('DSA'))) && 
            (note.complexity.time && note.complexity.time !== 'N/A' && note.complexity.time !== '10%');

        const complexityPanelHtml = hasComplexity ? `
                        <!-- Complexity panel at bottom of the note sheet -->
                        <div class="complexity-panel" style="margin-top: 32px; background-color: var(--bg-input);">
                            <h4 style="font-weight: 700; color: var(--text-main); border-bottom: 1px solid var(--border-color); padding-bottom: 6px;">Complexity Sheet</h4>
                            <table class="complexity-table">
                                <tr><td>Time Complexity</td><td>${note.complexity.time}</td></tr>
                                <tr><td>Space Complexity</td><td>${note.complexity.space}</td></tr>
                                <tr><td>Best Case</td><td>${note.complexity.best}</td></tr>
                                <tr><td>Worst Case</td><td>${note.complexity.worst}</td></tr>
                                <tr><td>Stability</td><td>${note.complexity.stable}</td></tr>
                                <tr><td>Frequency Index</td><td>${note.complexity.frequency}</td></tr>
                            </table>
                            <div style="margin-top: 12px; border-top: 1px solid var(--border-color); padding-top: 8px;">
                                <strong>Optimization Tip:</strong>
                                <p style="color: var(--text-muted); font-size: 0.75rem; margin-top: 4px; line-height: 1.4;">${note.complexity.tips}</p>
                            </div>
                        </div>
        ` : '';

        pageContainer.innerHTML = `
            <!-- Sticky Editor Toolbar Wrapper -->
            <div class="note-editor-toolbar">
            <!-- Template styling bar -->
            <div class="template-bar">
                <div style="display: flex; align-items: center; gap: 10px;">
                    <button class="icon-btn" id="btn-toggle-sidebar" title="${this.isNoteListCollapsed ? 'Show Note List' : 'Hide Note List'}" aria-expanded="${!this.isNoteListCollapsed}"><i data-lucide="${this.isNoteListCollapsed ? 'panel-left-open' : 'panel-left-close'}"></i></button>
                    <select id="note-template-select">
                        <option value="Classic Notebook" ${note.template === 'Classic Notebook' ? 'selected' : ''}>Classic Notebook</option>
                        <option value="Handwritten Notebook" ${note.template === 'Handwritten Notebook' ? 'selected' : ''}>Handwritten Notebook</option>
                        <option value="Grid Paper" ${note.template === 'Grid Paper' ? 'selected' : ''}>Grid Paper</option>
                        <option value="Cornell Notes" ${note.template === 'Cornell Notes' ? 'selected' : ''}>Cornell Notes</option>
                        <option value="Sticky Notes" ${note.template === 'Sticky Notes' ? 'selected' : ''}>Sticky Notes</option>
                    </select>
                    <button class="icon-btn ${note.favorite ? 'active' : ''}" id="btn-note-fav" title="Favorite"><i data-lucide="star" ${note.favorite ? 'style="fill: var(--color-primary); color: var(--color-primary);"' : ''}></i></button>
                    <button class="icon-btn ${note.pinned ? 'active' : ''}" id="btn-note-pin" title="Pin"><i data-lucide="pin" ${note.pinned ? 'style="color: var(--color-accent);"' : ''}></i></button>
                </div>
                
                <div style="display: flex; gap: 10px; align-items: center;">
                    <div style="position: relative; display: inline-block;">
                        <button class="btn btn-secondary btn-sm" id="btn-add-sticky" title="Add Drag-and-Write Sticky Note"><i data-lucide="sticky-note"></i><span>Sticky</span></button>
                        <!-- Floating color picker popover -->
                        <div id="sticky-color-popover" class="hidden" style="position: absolute; top: 100%; left: 0; z-index: 100; background-color: var(--bg-card); border: 1px solid var(--border-color); border-radius: var(--radius-md); box-shadow: var(--shadow-lg); padding: 8px; display: flex; gap: 8px; margin-top: 6px;">
                            <div class="sticky-color-dot" style="background-color: #fef08a; width: 20px; height: 20px; border-radius: 50%; cursor: pointer; border: 1px solid rgba(0,0,0,0.15);" data-color="#fef08a" title="Yellow"></div>
                            <div class="sticky-color-dot" style="background-color: #fbcfe8; width: 20px; height: 20px; border-radius: 50%; cursor: pointer; border: 1px solid rgba(0,0,0,0.15);" data-color="#fbcfe8" title="Pink"></div>
                            <div class="sticky-color-dot" style="background-color: #bfdbfe; width: 20px; height: 20px; border-radius: 50%; cursor: pointer; border: 1px solid rgba(0,0,0,0.15);" data-color="#bfdbfe" title="Blue"></div>
                            <div class="sticky-color-dot" style="background-color: #bbf7d0; width: 20px; height: 20px; border-radius: 50%; cursor: pointer; border: 1px solid rgba(0,0,0,0.15);" data-color="#bbf7d0" title="Green"></div>
                            <div class="sticky-color-dot" style="background-color: #fed7aa; width: 20px; height: 20px; border-radius: 50%; cursor: pointer; border: 1px solid rgba(0,0,0,0.15);" data-color="#fed7aa" title="Orange"></div>
                        </div>
                    </div>
                    <button class="btn btn-secondary btn-sm" id="btn-add-image" title="Insert Local Image"><i data-lucide="image"></i><span>Image</span></button>
                    <button class="btn btn-secondary btn-sm" id="btn-note-import" title="Import document into this note"><i data-lucide="file-up"></i><span>Import</span></button>
                    <button class="btn btn-secondary btn-sm" id="btn-toggle-draw"><i data-lucide="pen-tool"></i><span>Draw</span></button>
                    <button class="btn btn-secondary btn-sm" id="btn-toggle-flow"><i data-lucide="git-commit"></i><span>Flowchart</span></button>
                    <button class="btn btn-primary btn-sm" id="btn-save-note" title="Save Note changes" style="background-color: var(--color-primary); color: white;"><i data-lucide="save"></i><span>Save</span></button>
                    <button class="btn btn-secondary btn-sm" id="btn-note-share" title="Copy Shareable Link to this Note"><i data-lucide="share-2"></i><span>Share</span></button>
                    <div style="position: relative; display: inline-block;">
                        <button class="btn btn-secondary btn-sm" id="btn-export-note" title="Export Note Options"><i data-lucide="download"></i><span>Export</span></button>
                        <!-- Dropdown menu -->
                        <div id="export-menu-dropdown" class="hidden" style="position: absolute; top: 100%; right: 0; z-index: 100; background-color: var(--bg-card); border: 1px solid var(--border-color); border-radius: var(--radius-md); box-shadow: var(--shadow-lg); padding: 6px; display: flex; flex-direction: column; gap: 4px; margin-top: 6px; min-width: 150px;">
                            <button class="export-dropdown-item" data-format="pdf" style="background: transparent; border: none; text-align: left; padding: 6px 12px; font-size: 0.8rem; color: var(--text-main); cursor: pointer; border-radius: var(--radius-sm); font-weight: 500; display: flex; align-items: center; gap: 8px; width: 100%;">
                                <i data-lucide="file-text" style="width: 12px; height: 12px; color: #ef4444;"></i>Save as PDF
                            </button>
                            <button class="export-dropdown-item" data-format="word" style="background: transparent; border: none; text-align: left; padding: 6px 12px; font-size: 0.8rem; color: var(--text-main); cursor: pointer; border-radius: var(--radius-sm); font-weight: 500; display: flex; align-items: center; gap: 8px; width: 100%;">
                                <i data-lucide="file-text" style="width: 12px; height: 12px; color: #3b82f6;"></i>Save as Word (.doc)
                            </button>
                        </div>
                    </div>
                    <button class="icon-btn" id="btn-note-delete" title="Delete Note" style="color: var(--color-accent);"><i data-lucide="trash-2"></i></button>
                </div>
            </div>

            <!-- Text Formatting toolbar -->
            <div class="formatting-bar" style="display: flex; align-items: center; gap: 6px; padding: 6px 16px; background-color: var(--bg-card); border-bottom: 1px solid var(--border-color); flex-wrap: wrap;">
                <select id="format-heading" title="Format Text Block" style="max-width: 105px; width: auto; padding: 4px 6px; border: 1px solid var(--border-color); border-radius: var(--radius-sm); background: var(--bg-card); color: var(--text-main); font-size: 0.75rem; font-weight: 600; cursor: pointer; outline: none; text-overflow: ellipsis;">
                    <option value="p">Normal</option>
                    <option value="h1">Heading 1</option>
                    <option value="h2">Heading 2</option>
                    <option value="h3">Heading 3</option>
                </select>

                <div class="font-size-control" style="position: relative; display: inline-flex; align-items: center; border: 1px solid var(--border-color); border-radius: var(--radius-sm); background: var(--bg-card);">
                    <button type="button" id="format-font-size-dec" class="icon-btn" title="Decrease Font Size" style="padding: 4px 6px; border: none; border-right: 1px solid var(--border-color); border-radius: 0; font-size: 0.75rem; font-weight: 700; line-height: 1;">-</button>
                    <input type="text" id="format-font-size" value="16" inputmode="numeric" title="Font Size (px) — type a size and press Enter" aria-label="Font Size in pixels" style="width: 34px; padding: 3px 2px; border: none; background: transparent; color: var(--text-main); font-size: 0.75rem; font-weight: 600; text-align: center; outline: none;">
                    <button type="button" id="format-font-size-presets-btn" class="icon-btn" title="Font Size Presets" style="padding: 4px 3px; border: none; border-radius: 0; display: inline-flex; align-items: center;"><i data-lucide="chevron-down" style="width: 10px; height: 10px; opacity: 0.7;"></i></button>
                    <button type="button" id="format-font-size-inc" class="icon-btn" title="Increase Font Size" style="padding: 4px 6px; border: none; border-left: 1px solid var(--border-color); border-radius: 0; font-size: 0.75rem; font-weight: 700; line-height: 1;">+</button>
                    <div id="format-font-size-menu" class="hidden" style="position: absolute; top: calc(100% + 4px); left: 0; z-index: 1000; min-width: 78px; background: var(--bg-card); border: 1px solid var(--border-color); border-radius: var(--radius-sm); box-shadow: var(--shadow-lg); padding: 4px; display: flex; flex-direction: column; gap: 2px;">
                        <button type="button" class="font-size-preset-opt" data-size="10" style="text-align: left; padding: 4px 8px; border: none; background: transparent; color: var(--text-main); font-size: 0.75rem; border-radius: var(--radius-sm); cursor: pointer;">10px</button>
                        <button type="button" class="font-size-preset-opt" data-size="12" style="text-align: left; padding: 4px 8px; border: none; background: transparent; color: var(--text-main); font-size: 0.75rem; border-radius: var(--radius-sm); cursor: pointer;">12px</button>
                        <button type="button" class="font-size-preset-opt" data-size="14" style="text-align: left; padding: 4px 8px; border: none; background: transparent; color: var(--text-main); font-size: 0.75rem; border-radius: var(--radius-sm); cursor: pointer;">14px</button>
                        <button type="button" class="font-size-preset-opt" data-size="16" style="text-align: left; padding: 4px 8px; border: none; background: transparent; color: var(--text-main); font-size: 0.75rem; border-radius: var(--radius-sm); cursor: pointer;">16px</button>
                        <button type="button" class="font-size-preset-opt" data-size="18" style="text-align: left; padding: 4px 8px; border: none; background: transparent; color: var(--text-main); font-size: 0.75rem; border-radius: var(--radius-sm); cursor: pointer;">18px</button>
                        <button type="button" class="font-size-preset-opt" data-size="24" style="text-align: left; padding: 4px 8px; border: none; background: transparent; color: var(--text-main); font-size: 0.75rem; border-radius: var(--radius-sm); cursor: pointer;">24px</button>
                        <button type="button" class="font-size-preset-opt" data-size="32" style="text-align: left; padding: 4px 8px; border: none; background: transparent; color: var(--text-main); font-size: 0.75rem; border-radius: var(--radius-sm); cursor: pointer;">32px</button>
                        <button type="button" class="font-size-preset-opt" data-size="48" style="text-align: left; padding: 4px 8px; border: none; background: transparent; color: var(--text-main); font-size: 0.75rem; border-radius: var(--radius-sm); cursor: pointer;">48px</button>
                    </div>
                </div>

                <div style="position: relative; display: inline-block;">
                    <button class="icon-btn color-picker-trigger" id="format-color-trigger" type="button" title="Text & Highlight Color" style="padding: 4px 8px; display: inline-flex; align-items: center; gap: 4px;">
                        <span style="display: inline-flex; flex-direction: column; align-items: center; line-height: 1;">
                            <i data-lucide="palette" style="width: 14px; height: 14px;"></i>
                            <span id="format-color-indicator" style="width: 14px; height: 3px; border-radius: 2px; background-color: #6366f1; margin-top: 1px;"></span>
                        </span>
                        <i data-lucide="chevron-down" style="width: 10px; height: 10px; opacity: 0.7;"></i>
                    </button>
                    <div id="color-grid-popover" class="hidden color-grid-popover" role="dialog" aria-label="Color Palette">
                        <div class="color-grid-tabs">
                            <button type="button" class="color-grid-tab active" data-mode="text">Text</button>
                            <button type="button" class="color-grid-tab" data-mode="highlight">Highlight</button>
                        </div>
                        <div class="color-grid-swatches" id="color-grid-swatches"></div>
                        <div class="color-grid-footer">
                            <button type="button" class="color-grid-reset" id="color-grid-reset" title="Reset color to default">Default</button>
                            <label class="color-grid-custom" title="Pick a custom color">
                                <span id="color-grid-custom-dot" class="color-grid-custom-dot"></span>
                                <span>Custom</span>
                                <input type="color" id="format-color-picker" value="#6366f1">
                            </label>
                        </div>
                        <div class="color-grid-preview" id="color-grid-preview">Pick a text color</div>
                    </div>
                </div>

                <div style="width: 1px; height: 16px; background-color: var(--border-color); margin: 0 2px;"></div>

                <button class="icon-btn" id="format-bold" title="Bold" style="padding: 4px 8px;"><i data-lucide="bold" style="width: 14px; height: 14px;"></i></button>
                <button class="icon-btn" id="format-italic" title="Italic" style="padding: 4px 8px;"><i data-lucide="italic" style="width: 14px; height: 14px;"></i></button>
                <button class="icon-btn" id="format-underline" title="Underline" style="padding: 4px 8px;"><i data-lucide="underline" style="width: 14px; height: 14px;"></i></button>

                <div style="width: 1px; height: 16px; background-color: var(--border-color); margin: 0 2px;"></div>

                <button class="icon-btn" id="format-align-left" title="Align Left" style="padding: 4px 8px;"><i data-lucide="align-left" style="width: 14px; height: 14px;"></i></button>
                <button class="icon-btn" id="format-align-center" title="Align Center" style="padding: 4px 8px;"><i data-lucide="align-center" style="width: 14px; height: 14px;"></i></button>
                <button class="icon-btn" id="format-align-right" title="Align Right" style="padding: 4px 8px;"><i data-lucide="align-right" style="width: 14px; height: 14px;"></i></button>
                
                <div style="width: 1px; height: 16px; background-color: var(--border-color); margin: 0 2px;"></div>
                <div style="position: relative; display: inline-block;">
                    <button class="icon-btn" id="format-link-note" type="button" title="Link to another note or URL" style="padding: 4px 8px;"><i data-lucide="link-2" style="width: 14px; height: 14px;"></i></button>
                    <div id="note-link-popover" class="hidden note-link-popover" role="dialog" aria-label="Link to Note or URL">
                        <div class="note-link-popover-header">Link to Note or URL</div>
                        <input type="text" id="note-link-search" class="note-link-search" placeholder="Search notes, type title, or paste URL..." autocomplete="off">
                        <div class="note-link-list" id="note-link-list"></div>
                    </div>
                </div>

                <div style="width: 1px; height: 16px; background-color: var(--border-color); margin: 0 2px;"></div>

                <button class="icon-btn" id="format-list-ul" title="Bulleted List" style="padding: 4px 8px;"><i data-lucide="list" style="width: 14px; height: 14px;"></i></button>
                <button class="icon-btn" id="format-list-ol" title="Numbered List" style="padding: 4px 8px;"><i data-lucide="list-ordered" style="width: 14px; height: 14px;"></i></button>
                <button class="icon-btn" id="format-list-check" title="Checklist / To-Do List" style="padding: 4px 8px;"><i data-lucide="check-square" style="width: 14px; height: 14px;"></i></button>

                <div style="width: 1px; height: 16px; background-color: var(--border-color); margin: 0 2px;"></div>

                <div style="position: relative; display: inline-block;">
                    <button class="icon-btn" id="format-insert-table" title="Insert Table" style="padding: 4px 8px;"><i data-lucide="table" style="width: 14px; height: 14px;"></i></button>
                    <div id="table-grid-popover" class="hidden table-grid-popover">
                        <div class="table-grid-cells" id="table-grid-cells"></div>
                        <div class="table-grid-label" id="table-grid-label">Insert Table</div>
                    </div>
                </div>

                <div style="position: relative; display: inline-block;">
                    <button class="icon-btn" id="format-insert-shape" type="button" title="Insert Shape" style="padding: 4px 8px; display: inline-flex; align-items: center; gap: 3px;">
                        <i data-lucide="shapes" style="width: 14px; height: 14px;"></i>
                        <i data-lucide="chevron-down" style="width: 10px; height: 10px; opacity: 0.7;"></i>
                    </button>
                    <div id="shape-grid-popover" class="hidden" style="position: absolute; top: calc(100% + 6px); right: 0; z-index: 1000; width: 196px; background: var(--bg-card); border: 1px solid var(--border-color); border-radius: var(--radius-md); box-shadow: var(--shadow-lg); padding: 8px;">
                        <div style="font-size: 0.7rem; font-weight: 700; color: var(--text-muted); margin-bottom: 6px;">INSERT SHAPE</div>
                        <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px;">
                            <button type="button" class="icon-btn shape-insert-opt" data-shape="rect" title="Rectangle" style="padding: 8px; display: flex; align-items: center; justify-content: center; border: 1px solid var(--border-color); border-radius: var(--radius-sm);"><i data-lucide="square" style="width: 16px; height: 16px;"></i></button>
                            <button type="button" class="icon-btn shape-insert-opt" data-shape="circle" title="Circle" style="padding: 8px; display: flex; align-items: center; justify-content: center; border: 1px solid var(--border-color); border-radius: var(--radius-sm);"><i data-lucide="circle" style="width: 16px; height: 16px;"></i></button>
                            <button type="button" class="icon-btn shape-insert-opt" data-shape="triangle" title="Triangle" style="padding: 8px; display: flex; align-items: center; justify-content: center; border: 1px solid var(--border-color); border-radius: var(--radius-sm);"><i data-lucide="triangle" style="width: 16px; height: 16px;"></i></button>
                            <button type="button" class="icon-btn shape-insert-opt" data-shape="rhombus" title="Diamond" style="padding: 8px; display: flex; align-items: center; justify-content: center; border: 1px solid var(--border-color); border-radius: var(--radius-sm);"><i data-lucide="diamond" style="width: 16px; height: 16px;"></i></button>
                            <button type="button" class="icon-btn shape-insert-opt" data-shape="line" title="Line" style="padding: 8px; display: flex; align-items: center; justify-content: center; border: 1px solid var(--border-color); border-radius: var(--radius-sm);"><i data-lucide="minus" style="width: 16px; height: 16px;"></i></button>
                            <button type="button" class="icon-btn shape-insert-opt" data-shape="arrow" title="Arrow" style="padding: 8px; display: flex; align-items: center; justify-content: center; border: 1px solid var(--border-color); border-radius: var(--radius-sm);"><i data-lucide="arrow-up-right" style="width: 16px; height: 16px;"></i></button>
                        </div>
                    </div>
                </div>
            </div>
            </div>

            <div style="flex: 1; overflow-y: auto; padding: 28px;">
                <div style="width: 100%; display: flex; flex-direction: column; gap: 24px;">

                    <!-- Flowchart generator container (Hidden by default) -->
                    <div id="flowchart-creator-overlay" class="hidden">
                        <!-- Handled by Flowchart component -->
                    </div>

                    <!-- Note Text Editor Sheets -->
                    <div class="${templateClass}" id="notebook-sheet-body" style="width: 100%; position: relative;">
                        <!-- Sketch Canvas Overlay Container (Always present, pointer-events: none by default) -->
                        <div id="drawing-canvas-overlay" style="position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; z-index: 3;"></div>
                        ${note.template === 'Cornell Notes' ? `
                            <div class="cornell-cue">
                                <h4 style="font-weight: 700; color: var(--color-primary);">Cue/Questions</h4>
                                <div contenteditable="true" style="outline: none; margin-top: 10px; font-size: 0.85rem;" id="cornell-cue-edit">
                                    ${note.cornellCue || '• Key parameters?<br>• Microtask vs Macrotask?'}
                                </div>
                            </div>
                            <div class="cornell-notes">
                                <input type="text" id="note-title-input" value="${note.title}" style="width: 100%; border: none; font-size: 1.5rem; font-weight: 800; color: inherit; outline: none; background: transparent; margin-bottom: 16px;">
                                <div contenteditable="true" style="outline: none; min-height: 350px;" id="note-text-edit">
                                    ${note.content}
                                </div>
                            </div>
                            <div class="cornell-summary">
                                <h4 style="font-weight: 700; color: var(--color-secondary);">Summary</h4>
                                <div contenteditable="true" style="outline: none; font-size: 0.85rem;" id="cornell-summary-edit">
                                    ${note.cornellSummary || 'JavaScript runs single-threaded by offloading asynchronous callbacks to queues, resolving Promises with highest microtask priority.'}
                                </div>
                            </div>
                        ` : `
                            <input type="text" id="note-title-input" value="${note.title}" style="width: 100%; border: none; font-size: 1.5rem; font-weight: 800; color: inherit; outline: none; background: transparent; margin-bottom: 16px; font-family: inherit;">
                            <div contenteditable="true" style="outline: none; min-height: 400px; font-family: inherit;" id="note-text-edit">
                                ${note.content}
                            </div>
                        `}

                        <!-- Conditional Complexity panel -->
                        ${complexityPanelHtml}
                    </div>
                </div>
            </div>

            <!-- Shared Floating Element Context Toolbar -->
            <div id="element-floating-toolbar" class="hidden" style="position: fixed; z-index: 1000; display: flex; align-items: center; gap: 6px; padding: 6px 10px; background-color: var(--bg-card); border: 1px solid var(--border-color); border-radius: var(--radius-md); box-shadow: var(--shadow-lg); pointer-events: auto; white-space: nowrap; width: max-content;"></div>
        `;

        lucide.createIcons();
        this.app.canvasBoard.render(document.getElementById('drawing-canvas-overlay'), true, note);
        this.setupEvents(note);
        
        const textEdit = document.getElementById('note-text-edit');
        if (textEdit) {
            if (this.sharedAccessMode === 'view') {
                textEdit.setAttribute('contenteditable', 'false');
                const titleInp = document.getElementById('note-title-input');
                if (titleInp) titleInp.setAttribute('readonly', 'true');
                document.querySelectorAll('.cornell-cues-edit, .cornell-summary-edit, .sticky-content').forEach(el => {
                    el.setAttribute('contenteditable', 'false');
                });
                const fmtBar = document.querySelector('.formatting-bar');
                if (fmtBar) fmtBar.style.display = 'none';
                ['#btn-toggle-sidebar', '#note-template-select', '#btn-note-fav', '#btn-note-pin', '#btn-add-sticky', '#btn-add-image', '#btn-note-import', '#btn-toggle-draw', '#btn-toggle-flow', '#btn-save-note', '#btn-note-delete'].forEach(sel => {
                    const el = document.querySelector(sel);
                    if (el) el.style.display = 'none';
                });
            } else {
                this.bindStickyNoteDragging(textEdit, note);
                this.bindShapeInteractions(textEdit, note);
            }
        }
    }

    setupEvents(note) {
        const templateSelect = document.getElementById('note-template-select');
        const favBtn = document.getElementById('btn-note-fav');
        const pinBtn = document.getElementById('btn-note-pin');
        const delBtn = document.getElementById('btn-note-delete');
        const exportBtn = document.getElementById('btn-export-note');
        const titleInput = document.getElementById('note-title-input');
        const textEdit = document.getElementById('note-text-edit');
        


        // Drawing & Flowchart buttons
        const drawBtn = document.getElementById('btn-toggle-draw');
        const flowBtn = document.getElementById('btn-toggle-flow');

        // Toggle Sidebar collapsed focus mode (dynamic icon, tooltip & persisted state)
        const toggleSidebarBtn = document.getElementById('btn-toggle-sidebar');
        if (toggleSidebarBtn) {
            const syncSidebarToggleUI = (isCollapsed) => {
                toggleSidebarBtn.classList.toggle('active', isCollapsed);
                toggleSidebarBtn.style.backgroundColor = isCollapsed ? 'var(--color-primary-glow)' : '';
                toggleSidebarBtn.setAttribute('title', isCollapsed ? 'Show Note List' : 'Hide Note List');
                toggleSidebarBtn.setAttribute('aria-expanded', String(!isCollapsed));
                toggleSidebarBtn.innerHTML = `<i data-lucide="${isCollapsed ? 'panel-left-open' : 'panel-left-close'}"></i>`;
                if (typeof lucide !== 'undefined') lucide.createIcons({ nodes: [toggleSidebarBtn] });
            };

            const grid = document.querySelector('.workspace-grid');
            if (grid) {
                grid.classList.toggle('sidebar-collapsed', this.isNoteListCollapsed);
                syncSidebarToggleUI(this.isNoteListCollapsed);
            }

            toggleSidebarBtn.addEventListener('click', () => {
                const targetGrid = document.querySelector('.workspace-grid');
                if (targetGrid) {
                    targetGrid.classList.toggle('sidebar-collapsed');
                    const isCollapsed = targetGrid.classList.contains('sidebar-collapsed');
                    this.isNoteListCollapsed = isCollapsed;
                    localStorage.setItem('pravio_note_list_collapsed', String(isCollapsed));
                    syncSidebarToggleUI(isCollapsed);
                }
            });
        }

        // Shareable Note Link generation (Server-backed Viewer/Editor + Real-Time Sync)
        const shareNoteBtn = document.getElementById('btn-note-share');
        if (shareNoteBtn) {
            shareNoteBtn.addEventListener('click', () => {
                note.title = (titleInput ? titleInput.value : note.title) || 'Untitled Note';
                if (textEdit) note.content = textEdit.innerHTML || '';
                if (this.app && typeof this.app.openShareModal === 'function') {
                    this.app.openShareModal({
                        localKey: 'note:' + note.id,
                        docType: 'note',
                        title: note.title,
                        typeLabel: 'note',
                        getPayload: () => this.app.buildNoteSharePayload(note)
                    });
                }
            });
        }

        // Add Sticky Note (Color Popover trigger)
        const addStickyBtn = document.getElementById('btn-add-sticky');
        const stickyPopover = document.getElementById('sticky-color-popover');
        if (addStickyBtn && stickyPopover) {
            addStickyBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                stickyPopover.classList.toggle('hidden');
            });
            
            // Close popover when clicking anywhere else
            document.addEventListener('click', () => {
                stickyPopover.classList.add('hidden');
            });
            
            stickyPopover.querySelectorAll('.sticky-color-dot').forEach(dot => {
                dot.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const color = dot.getAttribute('data-color');
                    stickyPopover.classList.add('hidden');
                    
                    const rot = (Math.random() * 6 - 3).toFixed(1);
                    const scrollOffset = textEdit.parentElement.scrollTop || 0;
                    const top = 100 + scrollOffset;
                    const left = 100 + Math.random() * 120;
                    
                    const stickyHtml = `
                        <div class="embedded-sticky-note" contenteditable="false" style="position: absolute; left: ${left}px; top: ${top}px; background-color: ${color}; transform: rotate(${rot}deg);" data-rot="${rot}">
                            <div class="sticky-handle" style="height: 18px; width: 100%; cursor: move; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.03); border-radius: var(--radius-sm) var(--radius-sm) 0 0; margin: -22px -14px 10px -14px; padding: 2px 0;">
                                <div style="width: 30px; height: 4px; background: rgba(0,0,0,0.15); border-radius: 2px;"></div>
                            </div>
                            <div class="sticky-content" contenteditable="true" style="outline: none; min-height: 120px;">
                                Type sticky note...
                            </div>
                        </div>
                    `;
                    
                    textEdit.appendChild(document.createRange().createContextualFragment(stickyHtml));
                    this.bindStickyNoteDragging(textEdit, note);
                    
                    note.content = textEdit.innerHTML;
                    note.lastEdited = new Date().toISOString();
                    this.app.saveToLocalStorage();
                });
            });
        }

        // Import document directly into the current note
        const noteImportBtn = document.getElementById('btn-note-import');
        if (noteImportBtn) {
            noteImportBtn.addEventListener('mousedown', () => this.app.saveImportCursor());
            noteImportBtn.addEventListener('click', () => this.app.openImportModal('current'));
        }

        // Insert Local Image
        const addImgBtn = document.getElementById('btn-add-image');
        if (addImgBtn) {
            addImgBtn.addEventListener('click', () => {
                const fileInput = document.createElement('input');
                fileInput.type = 'file';
                fileInput.accept = 'image/*';
                fileInput.onchange = (e) => {
                    const file = e.target.files[0];
                    if (file) {
                        const reader = new FileReader();
                        reader.onload = (readerEvent) => {
                            const imgHtml = `
                                <div class="resizable-image-container" style="width: 320px; height: 240px;">
                                    <img src="${readerEvent.target.result}" class="embedded-note-image" />
                                </div>
                            `;
                            textEdit.focus();
                            document.execCommand('insertHTML', false, imgHtml);
                            
                            note.content = textEdit.innerHTML;
                            note.lastEdited = new Date().toISOString();
                            this.app.saveToLocalStorage();
                        };
                        reader.readAsDataURL(file);
                    }
                };
                fileInput.click();
            });
        }

        // Rich Text Formatting commands helper
        const bindFormatBtn = (id, command, arg = null) => {
            const btn = document.getElementById(id);
            if (btn) {
                btn.addEventListener('mousedown', (e) => {
                    e.preventDefault(); // Prevents losing input focus selection!
                });
                btn.addEventListener('click', () => {
                    document.execCommand(command, false, arg);
                    note.content = textEdit.innerHTML;
                    note.lastEdited = new Date().toISOString();
                    this.app.saveToLocalStorage();
                });
            }
        };

        // Bind core formatting triggers
        bindFormatBtn('format-bold', 'bold');
        bindFormatBtn('format-italic', 'italic');
        bindFormatBtn('format-underline', 'underline');
        bindFormatBtn('format-align-left', 'justifyLeft');
        bindFormatBtn('format-align-center', 'justifyCenter');
        bindFormatBtn('format-align-right', 'justifyRight');
        bindFormatBtn('format-list-ul', 'insertUnorderedList');
        bindFormatBtn('format-list-ol', 'insertOrderedList');

        // Helper to save/restore selection inside note editor
        let savedEditorRange = null;
        const saveEditorSelection = () => {
            const sel = window.getSelection();
            if (sel && sel.rangeCount > 0 && textEdit.contains(sel.anchorNode)) {
                savedEditorRange = sel.getRangeAt(0).cloneRange();
            }
        };
        const restoreEditorSelection = () => {
            textEdit.focus();
            if (savedEditorRange) {
                const sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(savedEditorRange);
            }
        };
        const persistNote = () => {
            note.content = textEdit.innerHTML;
            note.lastEdited = new Date().toISOString();
            this.app.saveToLocalStorage();
        };

        // Bind Checklist / To-Do List button
        const checklistBtn = document.getElementById('format-list-check');
        if (checklistBtn) {
            checklistBtn.addEventListener('mousedown', (e) => {
                e.preventDefault();
                saveEditorSelection();
            });
            checklistBtn.addEventListener('click', () => {
                restoreEditorSelection();
                const sel = window.getSelection();
                const selectedText = sel && !sel.isCollapsed ? sel.toString() : '';

                const buildItemHtml = (label) =>
                    `<div class="note-checklist-item"><input type="checkbox" class="note-checklist-checkbox" contenteditable="false"><span class="note-checklist-text">${label || '<br>'}</span></div>`;

                if (selectedText.trim()) {
                    const lines = selectedText.split(/\r?\n/).filter(l => l.trim().length > 0);
                    const html = lines.map(l => {
                        const safe = l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                        return buildItemHtml(safe);
                    }).join('');
                    document.execCommand('insertHTML', false, html);
                } else {
                    const item = document.createElement('div');
                    item.className = 'note-checklist-item';
                    item.innerHTML = '<input type="checkbox" class="note-checklist-checkbox" contenteditable="false"><span class="note-checklist-text"><br></span>';

                    if (sel && sel.rangeCount > 0 && textEdit.contains(sel.anchorNode)) {
                        const range = sel.getRangeAt(0);
                        range.deleteContents();
                        range.insertNode(item);
                    } else {
                        textEdit.appendChild(item);
                    }

                    const span = item.querySelector('.note-checklist-text');
                    if (span) {
                        const newRange = document.createRange();
                        newRange.setStart(span, 0);
                        newRange.collapse(true);
                        sel.removeAllRanges();
                        sel.addRange(newRange);
                    }
                }

                persistNote();
            });
        }

        // Persist checkbox checked state attribute and completed styling
        textEdit.addEventListener('change', (e) => {
            if (e.target && e.target.classList && e.target.classList.contains('note-checklist-checkbox')) {
                const cb = e.target;
                if (cb.checked) {
                    cb.setAttribute('checked', 'checked');
                } else {
                    cb.removeAttribute('checked');
                }
                const row = cb.closest('.note-checklist-item');
                if (row) {
                    row.classList.toggle('checked', cb.checked);
                }
                persistNote();
            }
        });

        // Continue or exit checklist on Enter
        textEdit.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' || e.shiftKey) return;
            const sel = window.getSelection();
            if (!sel || sel.rangeCount === 0) return;
            const anchorEl = sel.anchorNode.nodeType === Node.ELEMENT_NODE ? sel.anchorNode : sel.anchorNode.parentElement;
            const currentItem = anchorEl ? anchorEl.closest('.note-checklist-item') : null;
            if (!currentItem || !textEdit.contains(currentItem)) return;

            e.preventDefault();
            const textSpan = currentItem.querySelector('.note-checklist-text');
            const isEmpty = !textSpan || textSpan.textContent.replace(/\u200B/g, '').trim() === '';

            if (isEmpty) {
                const p = document.createElement('p');
                p.innerHTML = '<br>';
                currentItem.replaceWith(p);
                const r = document.createRange();
                r.setStart(p, 0);
                r.collapse(true);
                sel.removeAllRanges();
                sel.addRange(r);
            } else {
                const nextItem = document.createElement('div');
                nextItem.className = 'note-checklist-item';
                nextItem.innerHTML = '<input type="checkbox" class="note-checklist-checkbox" contenteditable="false"><span class="note-checklist-text"><br></span>';
                currentItem.after(nextItem);
                const nextSpan = nextItem.querySelector('.note-checklist-text');
                const r = document.createRange();
                r.setStart(nextSpan, 0);
                r.collapse(true);
                sel.removeAllRanges();
                sel.addRange(r);
            }
            persistNote();
        });

        // Bind Insert Shape button & popover
        const insertShapeBtn = document.getElementById('format-insert-shape');
        const shapePopover = document.getElementById('shape-grid-popover');
        if (insertShapeBtn && shapePopover) {
            const shapeDefaults = {
                rect: { w: 130, h: 80, svg: '<svg width="100%" height="100%" viewBox="0 0 110 70" preserveAspectRatio="none" style="display: block;"><rect x="3" y="3" width="104" height="64" rx="4" fill="rgba(99, 102, 241, 0.1)" stroke="#6366f1" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>' },
                circle: { w: 90, h: 90, svg: '<svg width="100%" height="100%" viewBox="0 0 80 80" preserveAspectRatio="none" style="display: block;"><ellipse cx="40" cy="40" rx="36" ry="36" fill="rgba(99, 102, 241, 0.1)" stroke="#6366f1" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>' },
                triangle: { w: 100, h: 88, svg: '<svg width="100%" height="100%" viewBox="0 0 90 80" preserveAspectRatio="none" style="display: block;"><polygon points="45,4 86,75 4,75" fill="rgba(99, 102, 241, 0.1)" stroke="#6366f1" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>' },
                rhombus: { w: 100, h: 90, svg: '<svg width="100%" height="100%" viewBox="0 0 90 80" preserveAspectRatio="none" style="display: block;"><polygon points="45,4 86,40 45,76 4,40" fill="rgba(99, 102, 241, 0.1)" stroke="#6366f1" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>' },
                line: { w: 140, h: 28, svg: '<svg width="100%" height="100%" viewBox="0 0 120 24" preserveAspectRatio="none" style="display: block;"><line x1="4" y1="12" x2="116" y2="12" stroke="#6366f1" stroke-width="2.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>' },
                arrow: { w: 140, h: 36, svg: '<svg width="100%" height="100%" viewBox="0 0 120 32" preserveAspectRatio="none" style="display: block;"><line x1="4" y1="16" x2="108" y2="16" stroke="#6366f1" stroke-width="2.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/><polyline points="98,7 112,16 98,25" fill="none" stroke="#6366f1" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>' }
            };

            insertShapeBtn.addEventListener('mousedown', (e) => {
                e.preventDefault();
                saveEditorSelection();
            });

            insertShapeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const colorPop = document.getElementById('color-grid-popover');
                const linkPop = document.getElementById('note-link-popover');
                if (colorPop) colorPop.classList.add('hidden');
                if (linkPop) linkPop.classList.add('hidden');
                if (tablePopover) tablePopover.classList.add('hidden');
                if (stickyPopover) stickyPopover.classList.add('hidden');
                shapePopover.classList.toggle('hidden');
            });

            shapePopover.querySelectorAll('.shape-insert-opt').forEach(opt => {
                opt.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    saveEditorSelection();
                });
                opt.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const shapeType = opt.getAttribute('data-shape');
                    const cfg = shapeDefaults[shapeType];
                    shapePopover.classList.add('hidden');
                    if (!cfg) return;

                    restoreEditorSelection();
                    const editorRect = textEdit.getBoundingClientRect();
                    let topPos = 40;
                    let leftPos = 40;
                    const sel = window.getSelection();
                    if (sel && sel.rangeCount > 0 && textEdit.contains(sel.anchorNode)) {
                        const r = sel.getRangeAt(0).getBoundingClientRect();
                        if (r.top || r.left) {
                            topPos = Math.max(10, Math.round(r.bottom - editorRect.top + 8));
                            leftPos = Math.max(10, Math.round(r.left - editorRect.left));
                        }
                    }

                    const shapeEl = document.createElement('div');
                    shapeEl.className = 'note-shape-inline';
                    shapeEl.setAttribute('contenteditable', 'false');
                    shapeEl.setAttribute('data-shape', shapeType);
                    shapeEl.setAttribute('data-rotation', '0');
                    shapeEl.style.cssText = `position: absolute; left: ${leftPos}px; top: ${topPos}px; width: ${cfg.w}px; height: ${cfg.h}px; cursor: move; user-select: none; z-index: 5; transform-origin: center center;`;
                    shapeEl.innerHTML = `${cfg.svg}<div class="shape-rotate-handle" title="Drag to rotate (hold Shift to snap 15°)" style="position: absolute; left: 50%; top: -20px; transform: translateX(-50%); width: 12px; height: 12px; background: #ffffff; border: 2px solid #6366f1; border-radius: 50%; cursor: grab; box-shadow: 0 1px 3px rgba(0,0,0,0.25);"></div><div class="shape-resize-handle" title="Drag to resize (hold Shift to lock aspect)" style="position: absolute; right: -5px; bottom: -5px; width: 11px; height: 11px; background: #6366f1; border: 2px solid #ffffff; border-radius: 50%; cursor: nwse-resize; box-shadow: 0 1px 3px rgba(0,0,0,0.25);"></div>`;
                    textEdit.appendChild(shapeEl);
                    this.bindShapeInteractions(textEdit, note);
                    persistNote();
                });
            });

            document.addEventListener('click', (e) => {
                if (!shapePopover.contains(e.target) && !insertShapeBtn.contains(e.target)) {
                    shapePopover.classList.add('hidden');
                }
            });
        }

        // Bind Insert Table button & quick grid picker
        const insertTableBtn = document.getElementById('format-insert-table');
        const tablePopover = document.getElementById('table-grid-popover');
        const tableGridCells = document.getElementById('table-grid-cells');
        const tableGridLabel = document.getElementById('table-grid-label');

        if (insertTableBtn && tablePopover && tableGridCells && tableGridLabel) {
            const maxRows = 6;
            const maxCols = 6;
            let cellsHtml = '';
            for (let r = 1; r <= maxRows; r++) {
                for (let c = 1; c <= maxCols; c++) {
                    cellsHtml += `<div class="table-grid-cell" data-row="${r}" data-col="${c}"></div>`;
                }
            }
            tableGridCells.innerHTML = cellsHtml;

            const highlightGrid = (rows, cols) => {
                tableGridCells.querySelectorAll('.table-grid-cell').forEach(cell => {
                    const cr = parseInt(cell.getAttribute('data-row'), 10);
                    const cc = parseInt(cell.getAttribute('data-col'), 10);
                    cell.classList.toggle('active', cr <= rows && cc <= cols);
                });
                tableGridLabel.textContent = rows > 0 && cols > 0 ? `${rows} × ${cols} Table` : 'Insert Table';
            };

            insertTableBtn.addEventListener('mousedown', (e) => {
                e.preventDefault();
                saveEditorSelection();
            });

            insertTableBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const colorPop = document.getElementById('color-grid-popover');
                const linkPop = document.getElementById('note-link-popover');
                const shapePop = document.getElementById('shape-grid-popover');
                if (colorPop) colorPop.classList.add('hidden');
                if (linkPop) linkPop.classList.add('hidden');
                if (shapePop) shapePop.classList.add('hidden');
                if (stickyPopover) stickyPopover.classList.add('hidden');
                tablePopover.classList.toggle('hidden');
                if (!tablePopover.classList.contains('hidden')) {
                    highlightGrid(0, 0);
                }
            });

            tableGridCells.addEventListener('mouseover', (e) => {
                const cell = e.target.closest('.table-grid-cell');
                if (!cell) return;
                highlightGrid(parseInt(cell.getAttribute('data-row'), 10), parseInt(cell.getAttribute('data-col'), 10));
            });

            tableGridCells.addEventListener('mouseleave', () => highlightGrid(0, 0));

            tableGridCells.addEventListener('mousedown', (e) => {
                e.preventDefault();
            });

            tableGridCells.addEventListener('click', (e) => {
                const cell = e.target.closest('.table-grid-cell');
                if (!cell) return;
                e.stopPropagation();

                const rows = parseInt(cell.getAttribute('data-row'), 10);
                const cols = parseInt(cell.getAttribute('data-col'), 10);
                tablePopover.classList.add('hidden');

                let tableHtml = '<table class="note-table"><thead><tr>';
                for (let c = 1; c <= cols; c++) {
                    tableHtml += `<th>Header ${c}</th>`;
                }
                tableHtml += '</tr></thead>';

                if (rows > 1) {
                    tableHtml += '<tbody>';
                    for (let r = 2; r <= rows; r++) {
                        tableHtml += '<tr>';
                        for (let c = 1; c <= cols; c++) {
                            tableHtml += '<td><br></td>';
                        }
                        tableHtml += '</tr>';
                    }
                    tableHtml += '</tbody>';
                }
                tableHtml += '</table><p><br></p>';

                restoreEditorSelection();
                const sel = window.getSelection();
                if (sel && sel.rangeCount > 0 && textEdit.contains(sel.anchorNode)) {
                    document.execCommand('insertHTML', false, tableHtml);
                } else {
                    textEdit.insertAdjacentHTML('beforeend', tableHtml);
                }

                persistNote();
            });

            document.addEventListener('click', (e) => {
                if (!tablePopover.contains(e.target) && !insertTableBtn.contains(e.target)) {
                    tablePopover.classList.add('hidden');
                }
            });
        }

        // Bind Zettelkasten note linker popover (search notes, link new title, or insert URL)
        const linkNoteBtn = document.getElementById('format-link-note');
        const linkPopover = document.getElementById('note-link-popover');
        const linkSearchInput = document.getElementById('note-link-search');
        const linkListEl = document.getElementById('note-link-list');

        if (linkNoteBtn && linkPopover && linkSearchInput && linkListEl) {
            const escapeHtml = (str) => String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
            const isUrl = (val) => /^https?:\/\/\S+$/i.test(val);

            const insertLinkElement = ({ label, noteId = '', title = '', url = '' }) => {
                restoreEditorSelection();
                const sel = window.getSelection();
                const hasSelection = sel && sel.rangeCount > 0 && !sel.isCollapsed && textEdit.contains(sel.anchorNode);
                const selectedText = hasSelection ? sel.toString().trim() : '';
                const finalLabel = selectedText || label;

                let anchorHtml = '';
                if (url) {
                    const safeUrl = escapeHtml(url);
                    anchorHtml = `<a class="note-link note-link-external" data-url="${safeUrl}" href="${safeUrl}" target="_blank" rel="noopener noreferrer" contenteditable="false">${escapeHtml(finalLabel)}</a>&nbsp;`;
                } else {
                    const safeTitle = escapeHtml(title);
                    const idAttr = noteId ? ` data-id="${escapeHtml(noteId)}"` : '';
                    anchorHtml = `<a class="note-link"${idAttr} data-title="${safeTitle}" href="#" contenteditable="false">${escapeHtml(finalLabel)}</a>&nbsp;`;
                }

                if (sel && sel.rangeCount > 0 && textEdit.contains(sel.anchorNode)) {
                    document.execCommand('insertHTML', false, anchorHtml);
                } else {
                    textEdit.insertAdjacentHTML('beforeend', anchorHtml);
                }

                persistNote();
                linkPopover.classList.add('hidden');
            };

            const getFolderName = (folderId) => {
                const f = this.app.folders.find(item => item.id === folderId);
                return f ? f.name : 'Notes';
            };

            const renderLinkList = (rawQuery = '') => {
                const query = rawQuery.trim();
                const lower = query.toLowerCase();
                const otherNotes = this.app.notes.filter(n => n.id !== note.id);
                const matches = lower
                    ? otherNotes.filter(n => (n.title || '').toLowerCase().includes(lower) || getFolderName(n.folderId).toLowerCase().includes(lower))
                    : otherNotes;

                let html = '';

                if (query && isUrl(query)) {
                    html += `
                        <button type="button" class="note-link-item note-link-create" data-action="url" data-url="${escapeHtml(query)}">
                            <span class="note-link-item-title">Link URL: ${escapeHtml(query)}</span>
                            <span class="note-link-item-badge">External</span>
                        </button>
                    `;
                } else {
                    html += matches.map(n => `
                        <button type="button" class="note-link-item" data-action="note" data-id="${escapeHtml(n.id)}" data-title="${escapeHtml(n.title || 'Untitled Note')}">
                            <span class="note-link-item-title">${escapeHtml(n.title || 'Untitled Note')}</span>
                            <span class="note-link-item-badge">${escapeHtml(getFolderName(n.folderId))}</span>
                        </button>
                    `).join('');

                    const exactExists = matches.some(n => (n.title || '').toLowerCase().trim() === lower);
                    if (query && !exactExists) {
                        html += `
                            <button type="button" class="note-link-item note-link-create" data-action="new" data-title="${escapeHtml(query)}">
                                <span class="note-link-item-title">+ Link to "${escapeHtml(query)}"</span>
                                <span class="note-link-item-badge">New</span>
                            </button>
                        `;
                    }

                    if (!html) {
                        html = `<div class="note-link-empty">No other notes yet. Type a title or URL above.</div>`;
                    }
                }

                linkListEl.innerHTML = html;
            };

            linkNoteBtn.addEventListener('mousedown', (e) => {
                e.preventDefault();
                saveEditorSelection();
            });

            linkNoteBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const colorPop = document.getElementById('color-grid-popover');
                if (colorPop) colorPop.classList.add('hidden');
                if (tablePopover) tablePopover.classList.add('hidden');
                if (stickyPopover) stickyPopover.classList.add('hidden');

                const willOpen = linkPopover.classList.contains('hidden');
                linkPopover.classList.toggle('hidden', !willOpen);
                if (willOpen) {
                    const sel = window.getSelection();
                    const prefill = (sel && !sel.isCollapsed && textEdit.contains(sel.anchorNode)) ? sel.toString().trim() : '';
                    linkSearchInput.value = prefill;
                    renderLinkList(prefill);
                    setTimeout(() => {
                        linkSearchInput.focus();
                        linkSearchInput.select();
                    }, 0);
                }
            });

            linkPopover.addEventListener('click', (e) => {
                e.stopPropagation();
            });

            linkSearchInput.addEventListener('input', () => {
                renderLinkList(linkSearchInput.value);
            });

            linkSearchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    e.preventDefault();
                    linkPopover.classList.add('hidden');
                    restoreEditorSelection();
                } else if (e.key === 'Enter') {
                    e.preventDefault();
                    const firstBtn = linkListEl.querySelector('.note-link-item');
                    if (firstBtn) {
                        firstBtn.click();
                    }
                }
            });

            linkListEl.addEventListener('mousedown', (e) => {
                e.preventDefault();
            });

            linkListEl.addEventListener('click', (e) => {
                const item = e.target.closest('.note-link-item');
                if (!item) return;
                e.stopPropagation();
                const action = item.getAttribute('data-action');
                if (action === 'url') {
                    const url = item.getAttribute('data-url');
                    insertLinkElement({ label: url, url });
                } else if (action === 'note') {
                    const id = item.getAttribute('data-id');
                    const title = item.getAttribute('data-title');
                    insertLinkElement({ label: title, noteId: id, title });
                } else if (action === 'new') {
                    const title = item.getAttribute('data-title');
                    insertLinkElement({ label: title, title });
                }
            });

            document.addEventListener('click', (e) => {
                if (!linkPopover.contains(e.target) && !linkNoteBtn.contains(e.target)) {
                    linkPopover.classList.add('hidden');
                }
            });
        }
        const headingSelect = document.getElementById('format-heading');
        if (headingSelect) {
            headingSelect.addEventListener('mousedown', () => {
                saveEditorSelection();
            });
            headingSelect.addEventListener('change', (e) => {
                const selectedBlock = e.target.value;
                restoreEditorSelection();
                document.execCommand('formatBlock', false, `<${selectedBlock}>`);
                headingSelect.value = selectedBlock;
                saveEditorSelection();
                note.content = textEdit.innerHTML;
                this.app.saveToLocalStorage();
            });
        }

        const sizeInput = document.getElementById('format-font-size');
        const sizeDecBtn = document.getElementById('format-font-size-dec');
        const sizeIncBtn = document.getElementById('format-font-size-inc');
        const sizePresetsBtn = document.getElementById('format-font-size-presets-btn');
        const sizeMenu = document.getElementById('format-font-size-menu');

        const cmdBtnMap = [
            ['format-bold', 'bold'],
            ['format-italic', 'italic'],
            ['format-underline', 'underline'],
            ['format-align-left', 'justifyLeft'],
            ['format-align-center', 'justifyCenter'],
            ['format-align-right', 'justifyRight'],
            ['format-list-ul', 'insertUnorderedList'],
            ['format-list-ol', 'insertOrderedList']
        ];

        const syncToolbarToSelection = () => {
            const sel = window.getSelection();
            if (!sel || sel.rangeCount === 0 || !textEdit.contains(sel.anchorNode)) return;

            saveEditorSelection();

            const node = sel.anchorNode.nodeType === Node.TEXT_NODE ? sel.anchorNode.parentElement : sel.anchorNode;

            if (headingSelect && document.activeElement !== headingSelect) {
                let blockTag = 'p';
                let cur = node;
                while (cur && cur !== textEdit) {
                    const tag = cur.tagName ? cur.tagName.toLowerCase() : '';
                    if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
                        blockTag = tag;
                        break;
                    }
                    cur = cur.parentElement;
                }
                headingSelect.value = blockTag;
            }

            if (sizeInput && document.activeElement !== sizeInput && node && node.nodeType === Node.ELEMENT_NODE) {
                const computedPx = Math.round(parseFloat(window.getComputedStyle(node).fontSize));
                if (!Number.isNaN(computedPx) && computedPx > 0) {
                    sizeInput.value = String(computedPx);
                }
            }

            cmdBtnMap.forEach(([id, cmd]) => {
                const btn = document.getElementById(id);
                if (btn) {
                    try {
                        btn.classList.toggle('active', document.queryCommandState(cmd));
                    } catch (_) { /* ignore */ }
                }
            });
        };

        if (this._selectionChangeHandler) {
            document.removeEventListener('selectionchange', this._selectionChangeHandler);
        }
        this._selectionChangeHandler = syncToolbarToSelection;
        document.addEventListener('selectionchange', this._selectionChangeHandler);
        textEdit.addEventListener('keyup', syncToolbarToSelection);
        textEdit.addEventListener('mouseup', syncToolbarToSelection);
        textEdit.addEventListener('input', syncToolbarToSelection);
        textEdit.addEventListener('focus', syncToolbarToSelection);

        cmdBtnMap.forEach(([id]) => {
            const btn = document.getElementById(id);
            if (btn) {
                btn.addEventListener('click', () => setTimeout(syncToolbarToSelection, 0));
            }
        });

        if (sizeInput) {
            const applyFontSize = (rawVal) => {
                const parsed = parseInt(String(rawVal).replace(/[^\d]/g, ''), 10);
                if (Number.isNaN(parsed)) {
                    syncToolbarToSelection();
                    return;
                }
                const clamped = Math.max(8, Math.min(144, parsed));
                const pxSize = `${clamped}px`;
                sizeInput.value = String(clamped);

                restoreEditorSelection();
                const sel = window.getSelection();
                if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
                    const range = sel.getRangeAt(0);
                    const selectedText = range.toString();
                    if (selectedText) {
                        const span = document.createElement('span');
                        span.style.fontSize = pxSize;
                        span.appendChild(range.extractContents());
                        range.insertNode(span);
                        const newRange = document.createRange();
                        newRange.selectNodeContents(span);
                        sel.removeAllRanges();
                        sel.addRange(newRange);
                        saveEditorSelection();
                    }
                } else {
                    document.execCommand('insertHTML', false, `<span style="font-size: ${pxSize};">&#8203;</span>`);
                    saveEditorSelection();
                }
                note.content = textEdit.innerHTML;
                this.app.saveToLocalStorage();
            };

            sizeInput.addEventListener('focus', () => {
                sizeInput.select();
            });

            sizeInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    applyFontSize(sizeInput.value);
                    textEdit.focus();
                } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    const cur = parseInt(sizeInput.value, 10) || 16;
                    applyFontSize(cur + 1);
                } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    const cur = parseInt(sizeInput.value, 10) || 16;
                    applyFontSize(cur - 1);
                }
            });

            sizeInput.addEventListener('change', () => {
                applyFontSize(sizeInput.value);
            });

            if (sizeDecBtn) {
                sizeDecBtn.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    saveEditorSelection();
                });
                sizeDecBtn.addEventListener('click', () => {
                    const cur = parseInt(sizeInput.value, 10) || 16;
                    applyFontSize(cur - 1);
                });
            }

            if (sizeIncBtn) {
                sizeIncBtn.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    saveEditorSelection();
                });
                sizeIncBtn.addEventListener('click', () => {
                    const cur = parseInt(sizeInput.value, 10) || 16;
                    applyFontSize(cur + 1);
                });
            }

            if (sizePresetsBtn && sizeMenu) {
                sizePresetsBtn.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    saveEditorSelection();
                });
                sizePresetsBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    sizeMenu.classList.toggle('hidden');
                });
                sizeMenu.querySelectorAll('.font-size-preset-opt').forEach(opt => {
                    opt.addEventListener('mousedown', (e) => {
                        e.preventDefault();
                        saveEditorSelection();
                    });
                    opt.addEventListener('click', () => {
                        sizeMenu.classList.add('hidden');
                        applyFontSize(opt.getAttribute('data-size'));
                    });
                });
                document.addEventListener('click', (e) => {
                    if (!sizeMenu.contains(e.target) && !sizePresetsBtn.contains(e.target)) {
                        sizeMenu.classList.add('hidden');
                    }
                });
            }
        }

        const colorTrigger = document.getElementById('format-color-trigger');
        const colorPopover = document.getElementById('color-grid-popover');
        const colorSwatches = document.getElementById('color-grid-swatches');
        const colorPreview = document.getElementById('color-grid-preview');
        const colorResetBtn = document.getElementById('color-grid-reset');
        const colorIndicator = document.getElementById('format-color-indicator');
        const colorCustomDot = document.getElementById('color-grid-custom-dot');
        const colorPicker = document.getElementById('format-color-picker');

        if (colorTrigger && colorPopover && colorSwatches && colorPicker) {
            const textPalette = [
                { name: 'Black', hex: '#0f172a' },
                { name: 'Slate', hex: '#334155' },
                { name: 'Gray', hex: '#64748b' },
                { name: 'Silver', hex: '#94a3b8' },
                { name: 'Light Gray', hex: '#cbd5e1' },
                { name: 'White', hex: '#ffffff' },
                { name: 'Brown', hex: '#78350f' },
                { name: 'Rose', hex: '#9f1239' },
                { name: 'Red', hex: '#dc2626' },
                { name: 'Coral', hex: '#ef4444' },
                { name: 'Orange', hex: '#ea580c' },
                { name: 'Amber', hex: '#d97706' },
                { name: 'Gold', hex: '#eab308' },
                { name: 'Lime', hex: '#65a30d' },
                { name: 'Green', hex: '#16a34a' },
                { name: 'Emerald', hex: '#059669' },
                { name: 'Teal', hex: '#0d9488' },
                { name: 'Cyan', hex: '#0891b2' },
                { name: 'Sky', hex: '#0284c7' },
                { name: 'Blue', hex: '#2563eb' },
                { name: 'Indigo', hex: '#6366f1' },
                { name: 'Violet', hex: '#7c3aed' },
                { name: 'Purple', hex: '#9333ea' },
                { name: 'Pink', hex: '#db2777' },
                { name: 'Soft Red', hex: '#f87171' },
                { name: 'Soft Orange', hex: '#fb923c' },
                { name: 'Soft Yellow', hex: '#facc15' },
                { name: 'Soft Green', hex: '#4ade80' },
                { name: 'Soft Teal', hex: '#2dd4bf' },
                { name: 'Soft Blue', hex: '#60a5fa' },
                { name: 'Soft Indigo', hex: '#818cf8' },
                { name: 'Soft Pink', hex: '#f472b6' }
            ];

            const highlightPalette = [
                { name: 'Yellow', hex: '#fef08a' },
                { name: 'Amber', hex: '#fde68a' },
                { name: 'Orange', hex: '#fed7aa' },
                { name: 'Peach', hex: '#fecaca' },
                { name: 'Pink', hex: '#fbcfe8' },
                { name: 'Lavender', hex: '#e9d5ff' },
                { name: 'Indigo', hex: '#c7d2fe' },
                { name: 'Sky', hex: '#bae6fd' },
                { name: 'Cyan', hex: '#a5f3fc' },
                { name: 'Mint', hex: '#99f6e4' },
                { name: 'Green', hex: '#bbf7d0' },
                { name: 'Lime', hex: '#d9f99d' },
                { name: 'Warm Gray', hex: '#e7e5e4' },
                { name: 'Cool Gray', hex: '#e2e8f0' },
                { name: 'Bright Red', hex: '#fca5a5' },
                { name: 'Bright Violet', hex: '#ddd6fe' }
            ];

            let colorMode = 'text';
            let activeTextColor = '#6366f1';
            let activeHighlightColor = '#fef08a';

            const getActiveColor = () => colorMode === 'text' ? activeTextColor : activeHighlightColor;
            const setActiveColor = (hex) => {
                if (colorMode === 'text') {
                    activeTextColor = hex;
                } else {
                    activeHighlightColor = hex;
                }
                if (colorIndicator) colorIndicator.style.backgroundColor = hex;
                if (colorCustomDot) colorCustomDot.style.backgroundColor = hex;
                colorPicker.value = hex;
            };

            const updatePreview = (text) => {
                if (colorPreview) {
                    colorPreview.textContent = text || (colorMode === 'text' ? 'Pick a text color' : 'Pick a highlight color');
                }
            };

            const renderSwatches = () => {
                const palette = colorMode === 'text' ? textPalette : highlightPalette;
                const current = getActiveColor().toLowerCase();
                colorSwatches.innerHTML = palette.map(({ name, hex }) => `
                    <button
                        type="button"
                        class="color-grid-swatch${hex.toLowerCase() === current ? ' active' : ''}"
                        data-color="${hex}"
                        data-name="${name}"
                        style="background-color: ${hex};"
                        title="${name} (${hex})"
                        aria-label="${name} ${hex}"
                    ></button>
                `).join('');
                if (colorIndicator) colorIndicator.style.backgroundColor = getActiveColor();
                if (colorCustomDot) colorCustomDot.style.backgroundColor = getActiveColor();
                colorPicker.value = getActiveColor();
                updatePreview();
            };

            const applySelectedColor = (color, isReset = false) => {
                restoreEditorSelection();
                const sel = window.getSelection();
                const hasSelection = sel && sel.rangeCount > 0 && !sel.isCollapsed && textEdit.contains(sel.anchorNode);

                if (colorMode === 'text') {
                    const targetColor = isReset ? window.getComputedStyle(textEdit).color : color;
                    try { document.execCommand('styleWithCSS', false, true); } catch (_) {}
                    if (hasSelection) {
                        document.execCommand('foreColor', false, targetColor);
                    } else if (sel && sel.rangeCount > 0 && textEdit.contains(sel.anchorNode)) {
                        document.execCommand('insertHTML', false, `<span style="color: ${targetColor};">&#8203;</span>`);
                    } else {
                        textEdit.insertAdjacentHTML('beforeend', `<span style="color: ${targetColor};">&#8203;</span>`);
                    }
                    if (!isReset) setActiveColor(color);
                } else {
                    const targetBg = isReset ? 'transparent' : color;
                    try { document.execCommand('styleWithCSS', false, true); } catch (_) {}
                    if (hasSelection) {
                        if (!document.execCommand('hiliteColor', false, targetBg)) {
                            document.execCommand('backColor', false, targetBg);
                        }
                    } else if (sel && sel.rangeCount > 0 && textEdit.contains(sel.anchorNode)) {
                        document.execCommand('insertHTML', false, `<span style="background-color: ${targetBg};">&#8203;</span>`);
                    }
                    if (!isReset) setActiveColor(color);
                }

                saveEditorSelection();
                persistNote();
                renderSwatches();
            };

            renderSwatches();

            colorTrigger.addEventListener('mousedown', (e) => {
                e.preventDefault();
                saveEditorSelection();
            });

            colorTrigger.addEventListener('click', (e) => {
                e.stopPropagation();
                if (tablePopover) tablePopover.classList.add('hidden');
                const linkPop = document.getElementById('note-link-popover');
                if (linkPop) linkPop.classList.add('hidden');
                if (stickyPopover) stickyPopover.classList.add('hidden');
                colorPopover.classList.toggle('hidden');
                if (!colorPopover.classList.contains('hidden')) {
                    renderSwatches();
                }
            });

            colorPopover.addEventListener('click', (e) => {
                e.stopPropagation();
            });

            colorPopover.querySelectorAll('.color-grid-tab').forEach(tab => {
                tab.addEventListener('mousedown', (e) => e.preventDefault());
                tab.addEventListener('click', (e) => {
                    e.stopPropagation();
                    colorMode = tab.getAttribute('data-mode') || 'text';
                    colorPopover.querySelectorAll('.color-grid-tab').forEach(t => t.classList.toggle('active', t === tab));
                    renderSwatches();
                });
            });

            colorSwatches.addEventListener('mouseover', (e) => {
                const swatch = e.target.closest('.color-grid-swatch');
                if (!swatch) return;
                updatePreview(`${swatch.getAttribute('data-name')} · ${swatch.getAttribute('data-color')}`);
            });

            colorSwatches.addEventListener('mouseleave', () => updatePreview());

            colorSwatches.addEventListener('mousedown', (e) => {
                e.preventDefault();
            });

            colorSwatches.addEventListener('click', (e) => {
                const swatch = e.target.closest('.color-grid-swatch');
                if (!swatch) return;
                e.stopPropagation();
                const hex = swatch.getAttribute('data-color');
                applySelectedColor(hex);
                colorPopover.classList.add('hidden');
            });

            if (colorResetBtn) {
                colorResetBtn.addEventListener('mousedown', (e) => e.preventDefault());
                colorResetBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    applySelectedColor('', true);
                    colorPopover.classList.add('hidden');
                });
            }

            colorPicker.addEventListener('mousedown', () => {
                saveEditorSelection();
            });
            colorPicker.addEventListener('input', (e) => {
                const hex = e.target.value;
                updatePreview(`Custom · ${hex}`);
                applySelectedColor(hex);
            });
            colorPicker.addEventListener('change', (e) => {
                const hex = e.target.value;
                applySelectedColor(hex);
                colorPopover.classList.add('hidden');
            });

            document.addEventListener('click', (e) => {
                if (!colorPopover.contains(e.target) && !colorTrigger.contains(e.target)) {
                    colorPopover.classList.add('hidden');
                }
            });

            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && !colorPopover.classList.contains('hidden')) {
                    colorPopover.classList.add('hidden');
                    restoreEditorSelection();
                }
            });
        }

        // Template change
        templateSelect.addEventListener('change', (e) => {
            note.template = e.target.value;
            this.loadNote(note);
            this.app.saveToLocalStorage();
        });

        // Favorite/Pin clicks
        favBtn.addEventListener('click', () => {
            note.favorite = !note.favorite;
            this.loadNote(note);
            this.filterNotesList();
            this.app.setupSidebarData();
            this.app.saveToLocalStorage();
        });

        pinBtn.addEventListener('click', () => {
            note.pinned = !note.pinned;
            this.loadNote(note);
            this.filterNotesList();
            this.app.setupSidebarData();
            this.app.saveToLocalStorage();
        });

        // Delete note
        delBtn.addEventListener('click', () => {
            if (confirm('Delete this note forever?')) {
                const idx = this.app.notes.indexOf(note);
                if (idx !== -1) {
                    this.app.notes.splice(idx, 1);
                    this.app.stats.notesCreated--;
                    this.app.saveToLocalStorage();
                    this.app.setupSidebarData();
                    this.render(document.getElementById('active-viewport'));
                }
            }
        });

        // Export Note dropdown toggling and formats router
        const exportMenu = document.getElementById('export-menu-dropdown');
        if (exportBtn && exportMenu) {
            exportBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                exportMenu.classList.toggle('hidden');
            });
            
            // Hide dropdown when clicking anywhere else
            document.addEventListener('click', (e) => {
                if (!exportMenu.contains(e.target) && e.target !== exportBtn) {
                    exportMenu.classList.add('hidden');
                }
            });

            // Bind format item clicks
            exportMenu.querySelectorAll('.export-dropdown-item').forEach(item => {
                item.addEventListener('click', (e) => {
                    e.stopPropagation();
                    exportMenu.classList.add('hidden');
                    
                    const format = item.getAttribute('data-format');
                    const cleanFileName = note.title.toLowerCase().replace(/[^a-z0-9]+/g, '_');
                    
                    if (format === 'pdf') {
                        // Open print window to export ONLY the note sheet content
                        const printWindow = window.open('', '_blank');
                        if (printWindow) {
                            const templateClass = note.template === 'Handwritten Notebook' ? 'template-handwritten' :
                                                 (note.template === 'Grid Paper' ? 'template-grid' :
                                                 (note.template === 'Cornell Notes' ? 'template-cornell' :
                                                 (note.template === 'Sticky Notes' ? 'template-sticky' : 'template-classic')));

                            const sheetElement = document.getElementById('notebook-sheet-body');
                            const sheetWidth = sheetElement ? sheetElement.getBoundingClientRect().width : 820;
                            const sheetHtml = sheetElement ? sheetElement.innerHTML : '';
                            const noteTitle = (note.title || 'Untitled Note').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
                            
                            printWindow.document.write(`
                                <html>
                                <head>
                                    <title>${noteTitle}</title>
                                    <link rel="stylesheet" href="style.css?v=2.4.0">
                                    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
                                    <style>
                                        * {
                                            -webkit-print-color-adjust: exact !important;
                                            print-color-adjust: exact !important;
                                        }
                                        body {
                                            background: white !important;
                                            color: black !important;
                                            padding: 24px !important;
                                            margin: 0 !important;
                                            font-family: 'Outfit', sans-serif;
                                        }
                                        #notebook-sheet-body {
                                            position: relative !important;
                                            box-shadow: none !important;
                                            border: none !important;
                                            margin: 0 auto !important;
                                            padding: 0 !important;
                                            background: white !important;
                                            color: black !important;
                                            width: ${Math.round(sheetWidth)}px !important;
                                            max-width: 100% !important;
                                        }
                                        #note-text-edit {
                                            position: relative !important;
                                        }
                                        /* Hide interactive/editing components */
                                        .sticky-handle, .resize-handle, .shape-resize-handle, .shape-rotate-handle, .canvas-toolbar, .note-editor-toolbar, .icon-btn, #element-floating-toolbar {
                                            display: none !important;
                                        }
                                    </style>
                                </head>
                                <body>
                                    <div class="${templateClass}" id="notebook-sheet-body">
                                        ${sheetHtml}
                                    </div>
                                    <script>
                                        window.onload = function() {
                                            setTimeout(function() {
                                                window.print();
                                                window.close();
                                            }, 400);
                                        };
                                    </script>
                                </body>
                                </html>
                            `);
                            printWindow.document.close();
                        }
                    } else if (format === 'markdown') {
                        // Save as Markdown (.md) - Export ALL contents cleanly
                        let mdContent = `# ${note.title}\n\n`;
                        mdContent += `*Category: ${note.category}*\n`;
                        mdContent += `*Last Edited: ${new Date(note.lastEdited).toLocaleString()}*\n\n`;
                        mdContent += `---\n\n`;
                        
                        let tempDiv = document.createElement('div');
                        tempDiv.innerHTML = note.content;
                        
                        // Extract and format sticky notes
                        const stickies = tempDiv.querySelectorAll('.embedded-sticky-note');
                        if (stickies.length > 0) {
                            mdContent += `## Sticky Notes\n`;
                            stickies.forEach((sticky, idx) => {
                                const contentDiv = sticky.querySelector('.sticky-content');
                                const text = contentDiv ? contentDiv.innerText.trim() : sticky.innerText.trim();
                                const color = sticky.style.backgroundColor || 'yellow';
                                mdContent += `> **Sticky Note #${idx + 1} (${color})**:\n> ${text}\n\n`;
                            });
                            mdContent += `---\n\n`;
                        }
                        
                        // Extract and format images
                        const images = tempDiv.querySelectorAll('.embedded-note-image');
                        if (images.length > 0) {
                            mdContent += `## Embedded Images\n`;
                            images.forEach((img, idx) => {
                                mdContent += `![Image #${idx + 1}](${img.src})\n\n`;
                            });
                            mdContent += `---\n\n`;
                        }
                        
                        // Strip out stickies and image containers so they don't print twice in note body text
                        tempDiv.querySelectorAll('.embedded-sticky-note, .resizable-image-container').forEach(el => el.remove());
                        
                        // Translate highlights
                        tempDiv.querySelectorAll('mark, span[style*="background-color"]').forEach(el => {
                            el.outerHTML = `==${el.innerText}==`;
                        });
                        
                        tempDiv.querySelectorAll('h1').forEach(h => h.outerHTML = `\n# ${h.innerText}\n`);
                        tempDiv.querySelectorAll('h2').forEach(h => h.outerHTML = `\n## ${h.innerText}\n`);
                        tempDiv.querySelectorAll('h3').forEach(h => h.outerHTML = `\n### ${h.innerText}\n`);
                        tempDiv.querySelectorAll('h4').forEach(h => h.outerHTML = `\n#### ${h.innerText}\n`);
                        tempDiv.querySelectorAll('p').forEach(p => p.outerHTML = `\n${p.innerText}\n`);
                        tempDiv.querySelectorAll('br').forEach(br => br.outerHTML = `\n`);
                        tempDiv.querySelectorAll('li').forEach(li => li.outerHTML = `* ${li.innerText}\n`);
                        
                        const bodyText = tempDiv.innerText.trim().replace(/\n{3,}/g, '\n\n');
                        mdContent += bodyText;
                        
                        // Append complexity info table
                        if (note.complexity && note.complexity.time && note.complexity.time !== 'N/A' && note.complexity.time !== '10%') {
                            mdContent += `\n\n---\n\n## Complexity Reference\n`;
                            mdContent += `| Metrics | Complexity Bounds |\n`;
                            mdContent += `| --- | --- |\n`;
                            mdContent += `| **Time Complexity** | ${note.complexity.time} |\n`;
                            mdContent += `| **Space Complexity** | ${note.complexity.space} |\n`;
                            mdContent += `| **Best Case** | ${note.complexity.best} |\n`;
                            mdContent += `| **Worst Case** | ${note.complexity.worst} |\n`;
                            mdContent += `| **Stability** | ${note.complexity.stable} |\n`;
                            mdContent += `| **Tip** | ${note.complexity.tips} |\n`;
                        }
                        
                        const link = document.createElement('a');
                        const file = new Blob([mdContent], { type: 'text/markdown;charset=utf-8;' });
                        link.href = URL.createObjectURL(file);
                        link.download = `${cleanFileName}_notes.md`;
                        document.body.appendChild(link);
                        link.click();
                        document.body.removeChild(link);
                    } else if (format === 'word') {
                        // Save as Word Document (.doc formatting) - Preserving all rich content (stickies, images, highlights)
                        const header = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${note.title}</title><style>body { font-family: sans-serif; line-height: 1.5; } h1 { color: #4f46e5; } .embedded-sticky-note { background: #fef08a; border-left: 4px solid #eab308; padding: 12px; margin: 12px 0; border-radius: 4px; } .sticky-handle { display: none !important; } .embedded-note-image { max-width: 100%; height: auto; border-radius: 4px; }</style></head><body>`;
                        const footer = "</body></html>";
                        const docContent = header + `<h1>${note.title}</h1><p><em>Category: ${note.category}</em></p><hr>` + note.content + footer;
                        
                        const link = document.createElement('a');
                        const file = new Blob(['\ufeff' + docContent], { type: 'application/msword' });
                        link.href = URL.createObjectURL(file);
                        link.download = `${cleanFileName}_notes.doc`;
                        document.body.appendChild(link);
                        link.click();
                        document.body.removeChild(link);
                    } else if (format === 'ppt') {
                        // Save as Presentation Slide Outline using pptxgenjs library (.pptx)
                        if (typeof PptxGenJS === 'undefined') {
                            alert("Presentation Outline engine is initializing. Please try again in a moment!");
                            return;
                        }
                        
                        const pptx = new PptxGenJS();
                        
                        // Slide 1: Title Slide
                        const slide1 = pptx.addSlide();
                        slide1.background = { fill: "F8FAFC" };
                        slide1.addText(note.title || "Untitled Presentation", {
                            x: 1.0, y: 1.5, w: 8.0, h: 1.5,
                            fontSize: 32, bold: true, color: "6366F1",
                            fontFace: "Arial", align: "center"
                        });
                        slide1.addText(`Topic Presentation Slide Outline\nCategory: ${note.category}\nCreated: ${new Date().toLocaleDateString()}`, {
                            x: 1.0, y: 3.2, w: 8.0, h: 2.0,
                            fontSize: 14, color: "0F172A",
                            fontFace: "Arial", align: "center"
                        });
                        
                        const tempDiv = document.createElement('div');
                        tempDiv.innerHTML = note.content;
                        
                        // Extract headings for main slide outline cards
                        const headings = tempDiv.querySelectorAll('h1, h2, h3');
                        if (headings.length > 0) {
                            headings.forEach((h, idx) => {
                                const slide = pptx.addSlide();
                                slide.background = { fill: "FFFFFF" };
                                slide.addText(`Slide ${idx + 2}: ${h.innerText}`, {
                                    x: 0.5, y: 0.5, w: 9.0, h: 0.8,
                                    fontSize: 22, bold: true, color: "6366F1",
                                    fontFace: "Arial"
                                });
                                slide.addText("• Key Study Reference Outline\n• Tap to edit slide key notes...", {
                                    x: 0.5, y: 1.5, w: 9.0, h: 4.0,
                                    fontSize: 16, color: "334155",
                                    fontFace: "Arial"
                                });
                            });
                        } else {
                            // Extract paragraphs for basic slides
                            const paragraphs = [...tempDiv.querySelectorAll('p, div')].map(p => p.innerText.trim()).filter(t => t.length > 15);
                            const uniqueParagraphs = [...new Set(paragraphs)].slice(0, 5);
                            uniqueParagraphs.forEach((pText, idx) => {
                                const slide = pptx.addSlide();
                                slide.background = { fill: "FFFFFF" };
                                slide.addText(`Slide ${idx + 2}: Topic Outline`, {
                                    x: 0.5, y: 0.5, w: 9.0, h: 0.8,
                                    fontSize: 22, bold: true, color: "6366F1",
                                    fontFace: "Arial"
                                });
                                slide.addText(pText, {
                                    x: 0.5, y: 1.5, w: 9.0, h: 4.0,
                                    fontSize: 16, color: "334155",
                                    fontFace: "Arial"
                                });
                            });
                        }
                        
                        // Append stickies as custom slide cards
                        const stickies = tempDiv.querySelectorAll('.embedded-sticky-note');
                        if (stickies.length > 0) {
                            stickies.forEach((sticky, idx) => {
                                const contentDiv = sticky.querySelector('.sticky-content');
                                const text = contentDiv ? contentDiv.innerText.trim() : sticky.innerText.trim();
                                
                                const slide = pptx.addSlide();
                                slide.background = { fill: "FEF08A" }; // yellow background
                                slide.addText(`Sticky Note #${idx + 1}`, {
                                    x: 0.5, y: 0.5, w: 9.0, h: 0.8,
                                    fontSize: 22, bold: true, color: "B45309",
                                    fontFace: "Arial"
                                });
                                slide.addText(text, {
                                    x: 0.5, y: 1.5, w: 9.0, h: 4.0,
                                    fontSize: 16, color: "78350F",
                                    fontFace: "Arial", italic: true
                                });
                            });
                        }
                        
                        pptx.writeFile({ fileName: `${cleanFileName}_presentation.pptx` });
                    }
                });
            });
        }

        // Save Note (manual click)
        const saveBtn = document.getElementById('btn-save-note');
        if (saveBtn) {
            saveBtn.addEventListener('click', () => {
                this.app.saveToLocalStorage(true);
            });
        }

        // Auto Save Text changes (updates recently edited timestamp)
        titleInput.addEventListener('input', () => {
            note.title = titleInput.value;
            note.lastEdited = new Date().toISOString();
            this.filterNotesList();
            this.app.saveToLocalStorage();
        });

        textEdit.addEventListener('input', () => {
            note.content = textEdit.innerHTML;
            note.lastEdited = new Date().toISOString();
            this.app.saveToLocalStorage();
        });

        const cueEdit = document.getElementById('cornell-cue-edit');
        const summaryEdit = document.getElementById('cornell-summary-edit');
        if (cueEdit) {
            cueEdit.addEventListener('input', () => {
                note.cornellCue = cueEdit.innerHTML;
                note.lastEdited = new Date().toISOString();
                this.app.saveToLocalStorage();
            });
        }
        if (summaryEdit) {
            summaryEdit.addEventListener('input', () => {
                note.cornellSummary = summaryEdit.innerHTML;
                note.lastEdited = new Date().toISOString();
                this.app.saveToLocalStorage();
            });
        }

        // Double click to write notes anywhere on the sheet
        textEdit.addEventListener('dblclick', (e) => {
            if (e.target.closest('.note-checklist-item, .note-table')) return;
            const selection = window.getSelection().toString().trim();
            if (selection === '') {
                const rect = textEdit.getBoundingClientRect();
                const x = e.clientX - rect.left;
                const y = e.clientY - rect.top;

                const block = document.createElement('div');
                block.className = 'floating-text-block';
                block.style.left = `${x}px`;
                block.style.top = `${y}px`;
                block.contentEditable = 'true';
                block.innerHTML = '&#8203;';
                
                textEdit.appendChild(block);
                
                // Focus immediately
                block.focus();

                // Save changes immediately when user types inside the floating block!
                block.addEventListener('input', () => {
                    note.content = textEdit.innerHTML;
                    note.lastEdited = new Date().toISOString();
                    this.app.saveToLocalStorage();
                });

                // Update note content on creation
                note.content = textEdit.innerHTML;
                note.lastEdited = new Date().toISOString();
                this.app.saveToLocalStorage();
            }
        });

        // Save note content on mouseup (captures custom image resizing sizes)
        textEdit.addEventListener('mouseup', () => {
            note.content = textEdit.innerHTML;
            note.lastEdited = new Date().toISOString();
            this.app.saveToLocalStorage();
        });

        // Delegate note-link clicks inside the note editor
        textEdit.addEventListener('click', (e) => {
            const noteLink = e.target.closest('.note-link');
            if (noteLink) {
                e.preventDefault();
                e.stopPropagation();

                const externalUrl = noteLink.getAttribute('data-url') || noteLink.getAttribute('href');
                if (noteLink.classList.contains('note-link-external') || (externalUrl && /^https?:\/\//i.test(externalUrl))) {
                    window.open(externalUrl, '_blank', 'noopener,noreferrer');
                    return;
                }

                const targetId = noteLink.getAttribute('data-id');
                const title = (noteLink.getAttribute('data-title') || noteLink.textContent || '').trim();
                let targetNote = targetId ? this.app.notes.find(n => n.id === targetId) : null;
                if (!targetNote && title) {
                    targetNote = this.app.notes.find(n => (n.title || '').toLowerCase().trim() === title.toLowerCase());
                }

                if (targetNote) {
                    this.app.activeFolderId = targetNote.folderId;
                    this.app.setupSidebarData();
                    this.filterNotesList();
                    this.loadNote(targetNote);
                } else if (title && confirm(`Note "${title}" does not exist yet. Create it now and open it?`)) {
                    const newNote = {
                        id: 'n-' + Date.now(),
                        folderId: note.folderId || this.app.activeFolderId || (this.app.folders[0] && this.app.folders[0].id),
                        title,
                        category: 'Programming Notes',
                        template: 'Classic Notebook',
                        pinned: false,
                        favorite: false,
                        tags: ['Linked'],
                        color: '#6366f1',
                        lastEdited: new Date().toISOString(),
                        content: '<p><br></p>',
                        code: '',
                        language: 'text',
                        flowchart: { nodes: [], links: [] },
                        quizzes: [],
                        flashcards: []
                    };
                    noteLink.setAttribute('data-id', newNote.id);
                    note.content = textEdit.innerHTML;
                    this.app.notes.unshift(newNote);
                    this.app.stats.notesCreated++;
                    this.app.activeFolderId = newNote.folderId;
                    this.app.saveToLocalStorage();
                    this.app.setupSidebarData();
                    this.filterNotesList();
                    this.loadNote(newNote);
                }
            }
        });

        // Floating Action Context Menu for Sticky Notes, Images, and Tables
        let activeSelectedElement = null;
        let activeTableCell = null;
        const floatingToolbar = document.getElementById('element-floating-toolbar');
        
        const showFloatingToolbar = (el, type) => {
            activeSelectedElement = el;
            if (!floatingToolbar) return;
            
            if (type === 'sticky') {
                const colors = ['#fef08a', '#fbcfe8', '#bfdbfe', '#bbf7d0', '#fed7aa'];
                floatingToolbar.innerHTML = `
                    <div style="display: flex; gap: 4px; border-right: 1px solid var(--border-color); padding-right: 6px; margin-right: 2px;">
                        ${colors.map(c => `
                            <div class="sticky-color-swatch" style="background-color: ${c}; width: 14px; height: 14px; border-radius: 50%; cursor: pointer; border: 1px solid rgba(0,0,0,0.15);" data-color="${c}"></div>
                        `).join('')}
                    </div>
                    <button class="btn btn-secondary btn-sm" id="btn-element-delete" style="color: var(--color-accent); border-color: var(--color-accent); padding: 2px 6px; font-size: 0.7rem; display: flex; align-items: center; gap: 4px;">
                        <i data-lucide="trash-2" style="width: 12px; height: 12px;"></i>Delete Note
                    </button>
                `;
                
                // Bind color selectors
                floatingToolbar.querySelectorAll('.sticky-color-swatch').forEach(swatch => {
                    swatch.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const color = swatch.getAttribute('data-color');
                        activeSelectedElement.style.backgroundColor = color;
                        
                        note.content = textEdit.innerHTML;
                        note.lastEdited = new Date().toISOString();
                        this.app.saveToLocalStorage();
                    });
                });
            } else if (type === 'image') {
                floatingToolbar.innerHTML = `
                    <button class="btn btn-secondary btn-sm" id="btn-element-delete" style="color: var(--color-accent); border-color: var(--color-accent); padding: 2px 6px; font-size: 0.7rem; display: flex; align-items: center; gap: 4px;">
                        <i data-lucide="trash-2" style="width: 12px; height: 12px;"></i>Delete Image
                    </button>
                `;
            } else if (type === 'shape') {
                const shapeColors = this.getThemeShapeColors();
                const curW = Math.round(el.offsetWidth || parseFloat(el.style.width) || 100);
                const curH = Math.round(el.offsetHeight || parseFloat(el.style.height) || 80);
                const curRot = Math.round(parseFloat(el.getAttribute('data-rotation')) || 0);
                floatingToolbar.innerHTML = `
                    <div style="display: flex; gap: 4px; border-right: 1px solid var(--border-color); padding-right: 6px; margin-right: 2px;">
                        ${shapeColors.map(c => `
                            <div class="shape-color-swatch" style="background-color: ${c}; width: 15px; height: 15px; border-radius: 50%; cursor: pointer; border: 1.5px solid var(--border-color);" data-color="${c}"></div>
                        `).join('')}
                    </div>
                    <label style="font-size: 0.7rem; color: var(--text-muted); display: inline-flex; align-items: center; gap: 3px;">W
                        <input type="number" id="shape-width-input" min="24" max="900" value="${curW}" style="width: 48px; padding: 2px 4px; border: 1px solid var(--border-color); border-radius: var(--radius-sm); background: var(--bg-card); color: var(--text-main); font-size: 0.7rem;">
                    </label>
                    <label style="font-size: 0.7rem; color: var(--text-muted); display: inline-flex; align-items: center; gap: 3px;">H
                        <input type="number" id="shape-height-input" min="16" max="900" value="${curH}" style="width: 48px; padding: 2px 4px; border: 1px solid var(--border-color); border-radius: var(--radius-sm); background: var(--bg-card); color: var(--text-main); font-size: 0.7rem;">
                    </label>
                    <label style="font-size: 0.7rem; color: var(--text-muted); display: inline-flex; align-items: center; gap: 3px; border-right: 1px solid var(--border-color); padding-right: 6px;">°
                        <input type="number" id="shape-rotate-input" min="-360" max="360" value="${curRot}" style="width: 46px; padding: 2px 4px; border: 1px solid var(--border-color); border-radius: var(--radius-sm); background: var(--bg-card); color: var(--text-main); font-size: 0.7rem;">
                    </label>
                    <button class="btn btn-secondary btn-sm" id="btn-element-delete" style="color: var(--color-accent); border-color: var(--color-accent); padding: 2px 6px; font-size: 0.7rem; display: flex; align-items: center; gap: 4px;">
                        <i data-lucide="trash-2" style="width: 12px; height: 12px;"></i>Delete
                    </button>
                `;

                floatingToolbar.querySelectorAll('.shape-color-swatch').forEach(swatch => {
                    swatch.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const color = swatch.getAttribute('data-color');
                        const svg = activeSelectedElement.querySelector('svg');
                        if (svg) {
                            svg.querySelectorAll('[stroke]').forEach(node => node.setAttribute('stroke', color));
                            svg.querySelectorAll('[fill]').forEach(node => {
                                if (node.getAttribute('fill') !== 'none') {
                                    node.setAttribute('fill', `${color}1a`);
                                }
                            });
                        }
                        const handle = activeSelectedElement.querySelector('.shape-resize-handle');
                        if (handle) handle.style.background = color;
                        const rotHandle = activeSelectedElement.querySelector('.shape-rotate-handle');
                        if (rotHandle) rotHandle.style.borderColor = color;
                        persistNote();
                    });
                });

                const wInput = floatingToolbar.querySelector('#shape-width-input');
                const hInput = floatingToolbar.querySelector('#shape-height-input');
                const rotInput = floatingToolbar.querySelector('#shape-rotate-input');
                if (wInput) {
                    wInput.addEventListener('input', () => {
                        const val = Math.max(24, Math.min(900, parseInt(wInput.value, 10) || 24));
                        activeSelectedElement.style.width = `${val}px`;
                        persistNote();
                    });
                }
                if (hInput) {
                    hInput.addEventListener('input', () => {
                        const val = Math.max(16, Math.min(900, parseInt(hInput.value, 10) || 16));
                        activeSelectedElement.style.height = `${val}px`;
                        persistNote();
                    });
                }
                if (rotInput) {
                    rotInput.addEventListener('input', () => {
                        const val = parseFloat(rotInput.value) || 0;
                        activeSelectedElement.style.transformOrigin = 'center center';
                        activeSelectedElement.style.transform = `rotate(${val}deg)`;
                        activeSelectedElement.setAttribute('data-rotation', String(val));
                        persistNote();
                    });
                }
            } else if (type === 'table') {
                floatingToolbar.innerHTML = `
                    <button class="btn btn-secondary btn-sm" id="btn-table-add-row" title="Add Row Below" style="padding: 2px 8px; font-size: 0.7rem; display: flex; align-items: center; gap: 4px;">
                        <i data-lucide="plus" style="width: 12px; height: 12px;"></i>Row
                    </button>
                    <button class="btn btn-secondary btn-sm" id="btn-table-add-col" title="Add Column Right" style="padding: 2px 8px; font-size: 0.7rem; display: flex; align-items: center; gap: 4px;">
                        <i data-lucide="plus" style="width: 12px; height: 12px;"></i>Col
                    </button>
                    <div style="width: 1px; height: 16px; background-color: var(--border-color); margin: 0 2px;"></div>
                    <button class="btn btn-secondary btn-sm" id="btn-table-del-row" title="Delete Current Row" style="padding: 2px 8px; font-size: 0.7rem; display: flex; align-items: center; gap: 4px;">
                        <i data-lucide="minus" style="width: 12px; height: 12px;"></i>Row
                    </button>
                    <button class="btn btn-secondary btn-sm" id="btn-table-del-col" title="Delete Current Column" style="padding: 2px 8px; font-size: 0.7rem; display: flex; align-items: center; gap: 4px;">
                        <i data-lucide="minus" style="width: 12px; height: 12px;"></i>Col
                    </button>
                    <div style="width: 1px; height: 16px; background-color: var(--border-color); margin: 0 2px;"></div>
                    <button class="btn btn-secondary btn-sm" id="btn-element-delete" title="Delete Table" style="color: var(--color-accent); border-color: var(--color-accent); padding: 2px 6px; font-size: 0.7rem; display: flex; align-items: center; gap: 4px;">
                        <i data-lucide="trash-2" style="width: 12px; height: 12px;"></i>Delete
                    </button>
                `;

                const addRowBtn = floatingToolbar.querySelector('#btn-table-add-row');
                const addColBtn = floatingToolbar.querySelector('#btn-table-add-col');
                const delRowBtn = floatingToolbar.querySelector('#btn-table-del-row');
                const delColBtn = floatingToolbar.querySelector('#btn-table-del-col');

                if (addRowBtn) {
                    addRowBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const table = activeSelectedElement;
                        if (!table) return;
                        const currentRow = (activeTableCell && table.contains(activeTableCell)) ? activeTableCell.closest('tr') : table.rows[table.rows.length - 1];
                        const colCount = currentRow ? currentRow.cells.length : (table.rows[0] ? table.rows[0].cells.length : 1);
                        const newRow = document.createElement('tr');
                        for (let i = 0; i < colCount; i++) {
                            const td = document.createElement('td');
                            td.innerHTML = '<br>';
                            newRow.appendChild(td);
                        }
                        if (currentRow && currentRow.parentElement.tagName === 'THEAD') {
                            let tbody = table.querySelector('tbody');
                            if (!tbody) {
                                tbody = document.createElement('tbody');
                                table.appendChild(tbody);
                            }
                            tbody.insertBefore(newRow, tbody.firstChild);
                        } else if (currentRow) {
                            currentRow.after(newRow);
                        } else {
                            let tbody = table.querySelector('tbody');
                            if (!tbody) {
                                tbody = document.createElement('tbody');
                                table.appendChild(tbody);
                            }
                            tbody.appendChild(newRow);
                        }
                        activeTableCell = newRow.cells[0] || activeTableCell;
                        persistNote();
                        showFloatingToolbar(table, 'table');
                    });
                }

                if (addColBtn) {
                    addColBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const table = activeSelectedElement;
                        if (!table) return;
                        const colIdx = (activeTableCell && table.contains(activeTableCell)) ? activeTableCell.cellIndex : (table.rows[0] ? table.rows[0].cells.length - 1 : 0);
                        Array.from(table.rows).forEach(row => {
                            const isHeader = row.parentElement && row.parentElement.tagName === 'THEAD';
                            const cell = document.createElement(isHeader ? 'th' : 'td');
                            cell.innerHTML = isHeader ? `Header ${colIdx + 2}` : '<br>';
                            const refCell = row.cells[colIdx];
                            if (refCell) {
                                refCell.after(cell);
                            } else {
                                row.appendChild(cell);
                            }
                        });
                        persistNote();
                        showFloatingToolbar(table, 'table');
                    });
                }

                if (delRowBtn) {
                    delRowBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const table = activeSelectedElement;
                        if (!table) return;
                        if (table.rows.length <= 1) {
                            table.remove();
                            floatingToolbar.classList.add('hidden');
                            activeTableCell = null;
                            persistNote();
                            return;
                        }
                        const currentRow = (activeTableCell && table.contains(activeTableCell)) ? activeTableCell.closest('tr') : table.rows[table.rows.length - 1];
                        if (currentRow) {
                            const section = currentRow.parentElement;
                            const fallbackRow = currentRow.previousElementSibling || currentRow.nextElementSibling;
                            currentRow.remove();
                            if (section && section.tagName === 'TBODY' && section.rows.length === 0) {
                                section.remove();
                            }
                            activeTableCell = (fallbackRow && fallbackRow.cells[0]) || (table.rows[0] && table.rows[0].cells[0]) || null;
                        }
                        persistNote();
                        showFloatingToolbar(table, 'table');
                    });
                }

                if (delColBtn) {
                    delColBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const table = activeSelectedElement;
                        if (!table) return;
                        const refRow = (activeTableCell && table.contains(activeTableCell)) ? activeTableCell.closest('tr') : table.rows[0];
                        if (!refRow || refRow.cells.length <= 1) {
                            table.remove();
                            floatingToolbar.classList.add('hidden');
                            activeTableCell = null;
                            persistNote();
                            return;
                        }
                        const colIdx = (activeTableCell && table.contains(activeTableCell)) ? activeTableCell.cellIndex : refRow.cells.length - 1;
                        Array.from(table.rows).forEach(row => {
                            if (row.cells[colIdx]) {
                                row.cells[colIdx].remove();
                            }
                        });
                        const nextCell = refRow.cells[Math.min(colIdx, refRow.cells.length - 1)] || null;
                        activeTableCell = nextCell;
                        persistNote();
                        showFloatingToolbar(table, 'table');
                    });
                }
            }
            
            lucide.createIcons();
            
            // Bind Delete button
            const deleteBtn = floatingToolbar.querySelector('#btn-element-delete');
            if (deleteBtn) {
                deleteBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    activeSelectedElement.remove();
                    floatingToolbar.classList.add('hidden');
                    activeTableCell = null;
                    
                    note.content = textEdit.innerHTML;
                    note.lastEdited = new Date().toISOString();
                    this.app.saveToLocalStorage();
                });
            }
            
            // Position above the selected item (or below if near the top bar)
            floatingToolbar.classList.remove('hidden');
            floatingToolbar.style.left = '0px';
            floatingToolbar.style.top = '0px';
            const rect = el.getBoundingClientRect();
            const tbRect = floatingToolbar.getBoundingClientRect();
            
            let x = rect.left + (rect.width - tbRect.width) / 2;
            let y = rect.top - tbRect.height - 8;
            
            // Keep in browser boundaries
            x = Math.max(10, Math.min(x, window.innerWidth - tbRect.width - 10));
            if (type === 'table') {
                const stickyToolbar = document.querySelector('#notes-panel .note-editor-toolbar');
                const minY = stickyToolbar ? stickyToolbar.getBoundingClientRect().bottom + 6 : 10;
                if (y < minY) {
                    y = rect.bottom + 8;
                }
                const maxY = Math.max(minY, window.innerHeight - tbRect.height - 10);
                if (y > maxY) {
                    y = maxY;
                }
            } else {
                y = Math.max(10, Math.min(y, Math.max(10, window.innerHeight - tbRect.height - 10)));
            }

            // Note: HTMLElement.offsetParent is always null for position: fixed elements,
            // so find the actual containing block (e.g. #notes-panel transformed by animation).
            let containingBlock = floatingToolbar.parentElement;
            while (containingBlock && containingBlock !== document.body && containingBlock !== document.documentElement) {
                const style = window.getComputedStyle(containingBlock);
                if (
                    (style.transform && style.transform !== 'none') ||
                    (style.perspective && style.perspective !== 'none') ||
                    (style.filter && style.filter !== 'none') ||
                    (style.backdropFilter && style.backdropFilter !== 'none') ||
                    (style.contain && /paint|layout|strict|content/.test(style.contain)) ||
                    (style.willChange && /transform|perspective|filter/.test(style.willChange))
                ) {
                    break;
                }
                containingBlock = containingBlock.parentElement;
            }
            if (containingBlock && containingBlock !== document.body && containingBlock !== document.documentElement) {
                const cbRect = containingBlock.getBoundingClientRect();
                x -= cbRect.left + containingBlock.clientLeft;
                y -= cbRect.top + containingBlock.clientTop;
            }
            
            floatingToolbar.style.left = `${x}px`;
            floatingToolbar.style.top = `${y}px`;
        };
        
        // Listen to clicks inside text area
        textEdit.addEventListener('click', (e) => {
            const sticky = e.target.closest('.embedded-sticky-note');
            const imgContainer = e.target.closest('.resizable-image-container');
            const shapeEl = e.target.closest('.note-shape-inline');
            const table = e.target.closest('.note-table') || e.target.closest('table');
            
            if (sticky) {
                e.stopPropagation();
                activeTableCell = null;
                showFloatingToolbar(sticky, 'sticky');
            } else if (imgContainer) {
                e.stopPropagation();
                activeTableCell = null;
                showFloatingToolbar(imgContainer, 'image');
            } else if (shapeEl) {
                e.stopPropagation();
                activeTableCell = null;
                showFloatingToolbar(shapeEl, 'shape');
            } else if (table) {
                e.stopPropagation();
                activeTableCell = e.target.closest('td, th');
                showFloatingToolbar(table, 'table');
            } else {
                activeTableCell = null;
                if (floatingToolbar) floatingToolbar.classList.add('hidden');
            }
        });

        // Tab through table cells; Tab on the last cell adds a new row
        textEdit.addEventListener('keydown', (e) => {
            if (e.key !== 'Tab') return;
            const sel = window.getSelection();
            if (!sel || sel.rangeCount === 0) return;
            const anchorEl = sel.anchorNode.nodeType === Node.ELEMENT_NODE ? sel.anchorNode : sel.anchorNode.parentElement;
            const cell = anchorEl ? anchorEl.closest('td, th') : null;
            const table = cell ? (cell.closest('.note-table') || cell.closest('table')) : null;
            if (!cell || !table || !textEdit.contains(table)) return;

            e.preventDefault();
            const allCells = Array.from(table.querySelectorAll('th, td'));
            const idx = allCells.indexOf(cell);
            if (idx === -1) return;

            let targetCell = null;
            if (e.shiftKey) {
                targetCell = allCells[idx - 1] || null;
            } else if (idx < allCells.length - 1) {
                targetCell = allCells[idx + 1];
            } else {
                const lastRow = cell.closest('tr') || table.rows[table.rows.length - 1];
                const colCount = lastRow ? lastRow.cells.length : 1;
                const newRow = document.createElement('tr');
                for (let i = 0; i < colCount; i++) {
                    const td = document.createElement('td');
                    td.innerHTML = '<br>';
                    newRow.appendChild(td);
                }
                if (lastRow && lastRow.parentElement && lastRow.parentElement.tagName === 'THEAD') {
                    let tbody = table.querySelector('tbody');
                    if (!tbody) {
                        tbody = document.createElement('tbody');
                        table.appendChild(tbody);
                    }
                    tbody.insertBefore(newRow, tbody.firstChild);
                } else if (lastRow) {
                    lastRow.after(newRow);
                } else {
                    table.appendChild(newRow);
                }
                targetCell = newRow.cells[0] || null;
                persistNote();
            }

            if (targetCell) {
                activeTableCell = targetCell;
                const r = document.createRange();
                r.selectNodeContents(targetCell);
                r.collapse(true);
                sel.removeAllRanges();
                sel.addRange(r);
                showFloatingToolbar(table, 'table');
            }
        });
        
        // Close menu on outer document clicks
        document.addEventListener('click', (e) => {
            if (floatingToolbar && !floatingToolbar.contains(e.target)) {
                floatingToolbar.classList.add('hidden');
            }
        });
        
        // Close menu on drag start
        textEdit.addEventListener('mousedown', (e) => {
            const handle = e.target.closest('.sticky-handle');
            if (handle && floatingToolbar) {
                floatingToolbar.classList.add('hidden');
            }
        });





        // Toggles Canvas sketching overlay
        drawBtn.addEventListener('click', () => {
            this.canvasActive = !this.canvasActive;
            const container = document.getElementById('drawing-canvas-overlay');

            if (container) {
                container.classList.toggle('drawing-active', this.canvasActive);
                drawBtn.classList.toggle('active', this.canvasActive);
                
                if (this.canvasActive) {
                    drawBtn.style.backgroundColor = 'var(--color-primary-glow)';
                } else {
                    drawBtn.style.backgroundColor = '';
                }
            }
        });

        // Toggles Flowchart SVG drawing
        flowBtn.addEventListener('click', () => {
            this.flowchartActive = !this.flowchartActive;
            const container = document.getElementById('flowchart-creator-overlay');
            if (container) {
                container.classList.toggle('hidden', !this.flowchartActive);
                flowBtn.classList.toggle('active', this.flowchartActive);
                
                if (this.flowchartActive) {
                    flowBtn.style.backgroundColor = 'var(--color-primary-glow)';
                    this.app.flowchartBoard.render(container, note);
                } else {
                    flowBtn.style.backgroundColor = '';
                }
            }
        });

    }

    bindShapeInteractions(textEdit, note) {
        textEdit.querySelectorAll('.note-shape-inline').forEach(shapeEl => {
            shapeEl.setAttribute('contenteditable', 'false');
            if (!shapeEl.style.position || shapeEl.style.position === 'static') {
                shapeEl.style.position = 'absolute';
                if (!shapeEl.style.left) shapeEl.style.left = '40px';
                if (!shapeEl.style.top) shapeEl.style.top = '40px';
            }
            if (!shapeEl.style.width) shapeEl.style.width = `${shapeEl.offsetWidth || 100}px`;
            if (!shapeEl.style.height) shapeEl.style.height = `${shapeEl.offsetHeight || 80}px`;
            shapeEl.style.cursor = 'move';
            shapeEl.style.userSelect = 'none';

            const svg = shapeEl.querySelector('svg');
            if (svg) {
                svg.setAttribute('width', '100%');
                svg.setAttribute('height', '100%');
                svg.setAttribute('preserveAspectRatio', 'none');
            }

            if (!shapeEl.querySelector('.shape-rotate-handle')) {
                const rotHandle = document.createElement('div');
                rotHandle.className = 'shape-rotate-handle';
                rotHandle.title = 'Drag to rotate (hold Shift to snap 15°)';
                rotHandle.style.cssText = 'position: absolute; left: 50%; top: -20px; transform: translateX(-50%); width: 12px; height: 12px; background: #ffffff; border: 2px solid #6366f1; border-radius: 50%; cursor: grab; box-shadow: 0 1px 3px rgba(0,0,0,0.25);';
                shapeEl.appendChild(rotHandle);
            }
            shapeEl.style.transformOrigin = 'center center';

            if (!shapeEl.querySelector('.shape-resize-handle')) {
                const handle = document.createElement('div');
                handle.className = 'shape-resize-handle';
                handle.title = 'Drag to resize (hold Shift to lock aspect)';
                handle.style.cssText = 'position: absolute; right: -5px; bottom: -5px; width: 11px; height: 11px; background: #6366f1; border: 2px solid #ffffff; border-radius: 50%; cursor: nwse-resize; box-shadow: 0 1px 3px rgba(0,0,0,0.25);';
                shapeEl.appendChild(handle);
            }

            shapeEl.removeAttribute('data-shape-wired');
            delete shapeEl.dataset.shapeWired;
            if (shapeEl.dataset.shapeWired) return;
            shapeEl.dataset.shapeWired = 'true';

            const startTransform = (clientX, clientY, mode) => {
                const startX = clientX;
                const startY = clientY;
                const startLeft = parseFloat(shapeEl.style.left) || shapeEl.offsetLeft || 0;
                const startTop = parseFloat(shapeEl.style.top) || shapeEl.offsetTop || 0;
                const startW = shapeEl.offsetWidth || parseFloat(shapeEl.style.width) || 100;
                const startH = shapeEl.offsetHeight || parseFloat(shapeEl.style.height) || 80;
                const aspect = startW / Math.max(1, startH);
                const rect = shapeEl.getBoundingClientRect();
                const centerX = rect.left + rect.width / 2;
                const centerY = rect.top + rect.height / 2;

                const onMove = (mx, my, shiftKey) => {
                    const dx = mx - startX;
                    const dy = my - startY;
                    if (mode === 'rotate') {
                        let deg = Math.round(Math.atan2(my - centerY, mx - centerX) * (180 / Math.PI) + 90);
                        deg = ((deg % 360) + 360) % 360;
                        if (shiftKey) {
                            deg = (Math.round(deg / 15) * 15) % 360;
                        }
                        shapeEl.style.transform = `rotate(${deg}deg)`;
                        shapeEl.setAttribute('data-rotation', String(deg));
                        const rotInput = document.getElementById('shape-rotate-input');
                        if (rotInput) rotInput.value = String(deg);
                    } else if (mode === 'resize') {
                        let newW = Math.max(24, Math.round(startW + dx));
                        let newH = Math.max(16, Math.round(startH + dy));
                        if (shiftKey) {
                            newH = Math.max(16, Math.round(newW / aspect));
                        }
                        shapeEl.style.width = `${newW}px`;
                        shapeEl.style.height = `${newH}px`;
                        const wInput = document.getElementById('shape-width-input');
                        const hInput = document.getElementById('shape-height-input');
                        if (wInput) wInput.value = String(newW);
                        if (hInput) hInput.value = String(newH);
                    } else {
                        shapeEl.style.left = `${Math.max(0, Math.round(startLeft + dx))}px`;
                        shapeEl.style.top = `${Math.max(0, Math.round(startTop + dy))}px`;
                    }
                };

                const onMouseMove = (ev) => onMove(ev.clientX, ev.clientY, ev.shiftKey);
                const onTouchMove = (ev) => {
                    if (ev.touches.length > 0) {
                        onMove(ev.touches[0].clientX, ev.touches[0].clientY, false);
                        ev.preventDefault();
                    }
                };
                const cleanup = () => {
                    document.removeEventListener('mousemove', onMouseMove);
                    document.removeEventListener('mouseup', cleanup);
                    document.removeEventListener('touchmove', onTouchMove);
                    document.removeEventListener('touchend', cleanup);
                    note.content = textEdit.innerHTML;
                    note.lastEdited = new Date().toISOString();
                    this.app.saveToLocalStorage();
                };

                document.addEventListener('mousemove', onMouseMove);
                document.addEventListener('mouseup', cleanup);
                document.addEventListener('touchmove', onTouchMove, { passive: false });
                document.addEventListener('touchend', cleanup);
            };

            const getMode = (target) => {
                if (target.closest('.shape-rotate-handle')) return 'rotate';
                if (target.closest('.shape-resize-handle')) return 'resize';
                return 'drag';
            };

            shapeEl.addEventListener('mousedown', (e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                startTransform(e.clientX, e.clientY, getMode(e.target));
            });

            shapeEl.addEventListener('touchstart', (e) => {
                if (e.touches.length === 0) return;
                e.stopPropagation();
                const t = e.touches[0];
                startTransform(t.clientX, t.clientY, getMode(e.target));
            }, { passive: false });
        });
    }

    bindStickyNoteDragging(textEdit, note) {
        textEdit.querySelectorAll('.embedded-sticky-note').forEach(sticky => {
            // Remove serialized drag wire state to re-enable dragging on note load
            sticky.removeAttribute('data-drag-wired');
            delete sticky.dataset.dragWired;

            // Auto-migrate old sticky notes to include the top drag handle if missing
            let handle = sticky.querySelector('.sticky-handle');
            if (!handle) {
                handle = document.createElement('div');
                handle.className = 'sticky-handle';
                handle.style.height = '18px';
                handle.style.width = '100%';
                handle.style.cursor = 'move';
                handle.style.display = 'flex';
                handle.style.alignItems = 'center';
                handle.style.justifyContent = 'center';
                handle.style.background = 'rgba(0,0,0,0.03)';
                handle.style.borderRadius = 'var(--radius-sm) var(--radius-sm) 0 0';
                handle.style.margin = '-22px -14px 10px -14px';
                handle.style.padding = '2px 0';
                handle.innerHTML = '<div style="width: 30px; height: 4px; background: rgba(0,0,0,0.15); border-radius: 2px;"></div>';
                
                let contentDiv = sticky.querySelector('.sticky-content');
                if (!contentDiv) {
                    contentDiv = document.createElement('div');
                    contentDiv.className = 'sticky-content';
                    contentDiv.contentEditable = 'true';
                    contentDiv.style.outline = 'none';
                    contentDiv.style.minHeight = '120px';
                    
                    // Move existing elements to contentDiv
                    while (sticky.firstChild) {
                        contentDiv.appendChild(sticky.firstChild);
                    }
                    sticky.appendChild(handle);
                    sticky.appendChild(contentDiv);
                } else {
                    sticky.insertBefore(handle, sticky.firstChild);
                }
            }
            
            // Set content editable on the main container off, keeping it on sticky-content only!
            sticky.setAttribute('contenteditable', 'false');
            const contentEditableDiv = sticky.querySelector('.sticky-content');
            if (contentEditableDiv) {
                contentEditableDiv.setAttribute('contenteditable', 'true');
                
                // Add input event listener to capture typed edits inside sticky notes live
                contentEditableDiv.addEventListener('input', () => {
                    note.content = textEdit.innerHTML;
                    note.lastEdited = new Date().toISOString();
                    this.app.saveToLocalStorage();
                });
            }

            if (sticky.dataset.dragWired) return;
            sticky.dataset.dragWired = 'true';
            
            let isDragging = false;
            let clickOffsetX = 0, clickOffsetY = 0;
            
            sticky.addEventListener('mousedown', (e) => {
                const clickedHandle = e.target.closest('.sticky-handle');
                if (clickedHandle) {
                    isDragging = true;
                    sticky.style.cursor = 'grabbing';
                    
                    const sheet = document.getElementById('notebook-sheet-body');
                    const sheetRect = sheet.getBoundingClientRect();
                    const stickyRect = sticky.getBoundingClientRect();
                    
                    clickOffsetX = e.clientX - stickyRect.left;
                    clickOffsetY = e.clientY - stickyRect.top;
                    
                    const onMouseMove = (ev) => {
                        if (!isDragging) return;
                        const currentSheetRect = sheet.getBoundingClientRect();
                        let x = ev.clientX - currentSheetRect.left - clickOffsetX;
                        let y = ev.clientY - currentSheetRect.top - clickOffsetY;
                        
                        // Relaxed bounds: allow dragging anywhere on the page
                        x = Math.max(-50, x);
                        y = Math.max(0, y);
                        
                        sticky.style.left = `${x}px`;
                        sticky.style.top = `${y}px`;
                    };
                    
                    const onMouseUp = () => {
                        isDragging = false;
                        sticky.style.cursor = 'default';
                        
                        note.content = textEdit.innerHTML;
                        note.lastEdited = new Date().toISOString();
                        this.app.saveToLocalStorage();
                        
                        document.removeEventListener('mousemove', onMouseMove);
                        document.removeEventListener('mouseup', onMouseUp);
                    };
                    
                    document.addEventListener('mousemove', onMouseMove);
                    document.addEventListener('mouseup', onMouseUp);
                    e.preventDefault();
                    e.stopPropagation();
                }
            });
            
            // Auto save on text edits
            const contentDiv = sticky.querySelector('.sticky-content');
            if (contentDiv) {
                contentDiv.addEventListener('input', () => {
                    note.content = textEdit.innerHTML;
                    this.app.saveToLocalStorage();
                });
            }
        });
    }
}
