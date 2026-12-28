// Pravio Notes Central App Coordinator

class App {
    constructor() {
        this.activeTab = 'dashboard';
        
        // App Database State (Load from localStorage if exists)
        this.folders = JSON.parse(localStorage.getItem('studenthub_folders')) || JSON.parse(localStorage.getItem('pravio_folders')) || [...initialFolders];
        this.notes = JSON.parse(localStorage.getItem('studenthub_notes')) || JSON.parse(localStorage.getItem('pravio_notes')) || [...initialNotes];

        // Self-healing migration to split Web Dev and Programming Languages folders
        let migrated = false;
        const oldFolderIdx = this.folders.findIndex(f => f.id === 'f-langs' && (f.name.includes('Web Dev') || f.name === 'Web Dev & Languages'));
        if (oldFolderIdx !== -1) {
            this.folders[oldFolderIdx].name = 'Programming Languages';
            this.folders[oldFolderIdx].icon = 'code';
            
            if (!this.folders.some(f => f.id === 'f-webdev')) {
                this.folders.push({ id: 'f-webdev', name: 'Web Development', icon: 'globe' });
            }
            migrated = true;
        }

        // Permanently filter out all built-in/pre-installed notes
        const builtInIds = ['n-eventloop', 'n-bubblesort', 'n-sqljoins', 'n-python-generators'];
        const originalNotesLength = this.notes.length;
        this.notes = this.notes.filter(note => !builtInIds.includes(note.id));
        if (this.notes.length !== originalNotesLength) {
            migrated = true;
        }

        if (migrated) {
            localStorage.setItem('pravio_folders', JSON.stringify(this.folders));
            localStorage.setItem('pravio_notes', JSON.stringify(this.notes));
        }
        const mockCheatsheets = [
            { id: 'cs-1', name: 'JavaScript Array Methods.pdf', type: 'pdf', size: '245 KB', date: 'Jul 06, 2026', data: '#' },
            { id: 'cs-2', name: 'Git Cheat Sheet.png', type: 'image', size: '420 KB', date: 'Jul 07, 2026', data: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect width="100" height="100" fill="%236366f1"/><text x="50" y="55" fill="white" font-family="sans-serif" font-size="12" text-anchor="middle">Git Cheatsheet</text></svg>' }
        ];
        this.cheatsheets = JSON.parse(localStorage.getItem('studenthub_cheatsheets')) || JSON.parse(localStorage.getItem('pravio_cheatsheets')) || mockCheatsheets;
        this.quizzes = [...initialQuizzes];
        
        // Populate flashcard deck from initial global cards + all note-specific cards
        const collectedFlashcards = [...initialFlashcards];
        this.notes.forEach(note => {
            if (note.flashcards) {
                note.flashcards.forEach(fc => {
                    if (!collectedFlashcards.some(c => c.question === fc.question)) {
                        collectedFlashcards.push({
                            category: note.category || 'Topic Study',
                            question: fc.question,
                            answer: fc.answer,
                            known: false
                        });
                    }
                });
            }
        });
        this.flashcards = collectedFlashcards;

        this.activeFolderId = null;
        this.activeTag = null;
        this.activeNote = null;
        
        // Stats
        this.stats = {
            notesCreated: this.notes.length,
            notesRead: 14,
            studyTime: 120, // mins
            streak: 6,
            quizzesCompleted: 8,
            cardsPracticed: 15
        };

        // Cache Elements
        this.navBtns = document.querySelectorAll('.nav-btn');
        this.viewport = document.getElementById('active-viewport');
        this.searchBar = document.getElementById('search-input');
        this.btnThemeToggle = document.getElementById('btn-theme-toggle');
        this.btnCreateNote = document.getElementById('btn-create-note');
        this.btnAddFolder = document.getElementById('btn-add-folder');
        
        // Modal elements
        this.btnImport = document.getElementById('btn-import-file');
        this.importBackdrop = document.getElementById('import-modal-backdrop');
        this.importModal = document.getElementById('import-modal');
        this.btnCloseImport = document.getElementById('btn-close-import');
        this.importDropzone = document.getElementById('import-drop-area');
        this.filePicker = document.getElementById('file-picker');
        this.importLoader = document.getElementById('import-loader');
        this.importDestGroup = document.getElementById('import-destination-group');
        this.importDestCurrent = document.getElementById('import-dest-current');
        this.importDestNew = document.getElementById('import-dest-new');
        this.importDestCurrentLabel = document.getElementById('import-dest-current-label');
        this.importDestNewLabel = document.getElementById('import-dest-new-label');
        this.importCurrentNoteName = document.getElementById('import-current-note-name');
        this.savedImportRange = null;
        this.importTargetMode = 'new';

        // Components
        this.dashboard = new Dashboard(this);
        this.editor = new Editor(this);
        this.canvasBoard = new CanvasBoard(this);
        this.studyHub = new StudyHub(this);
        this.aiAssistant = new AIAssistant(this);
        this.flowchartBoard = new FlowchartBoard(this);

        this.init();
    }

    init() {
        this.setupNavigation();
        this.setupSidebarData();
        this.setupThemeToggle();
        this.setupNoteCreation();
        this.setupSearch();
        this.setupImportModal();
        this.setupFolderCreation();
        if (this.aiAssistant) {
            this.aiAssistant.init();
        }

        // Load Default View (or isolated shared Drawing Canvas / Notebook from URL hash)
        const rawHash = window.location.hash || '';
        if (rawHash.startsWith('#canvas')) {
            const queryPart = rawHash.split('?')[1] || '';
            const params = new URLSearchParams(queryPart);
            const boardParam = params.get('board');
            const drawingParam = params.get('drawing');
            const access = params.get('access') === 'edit' ? 'edit' : 'view';
            let sharedTitle = 'Shared Drawing Canvas';

            if (boardParam) {
                try {
                    const jsonStr = decodeURIComponent(escape(atob(boardParam)));
                    const parsed = JSON.parse(jsonStr);
                    this.canvasBoard.sharedBoardPayload = parsed;
                    sharedTitle = parsed.title || sharedTitle;
                } catch (_) {
                    // ignore invalid board payload
                }
            } else if (drawingParam) {
                this.canvasBoard.sharedBoardPayload = {
                    title: 'Shared Sketch',
                    items: [{
                        id: 'it_shared_' + Date.now().toString(36),
                        type: 'image',
                        x: 80,
                        y: 80,
                        w: 720,
                        h: 440,
                        src: drawingParam
                    }],
                    panX: 0,
                    panY: 0,
                    zoom: 1
                };
                sharedTitle = 'Shared Sketch';
            }

            if (boardParam || drawingParam) {
                this.canvasBoard.sharedAccessMode = access;
                this.enterSharedOnlyMode({ kind: 'canvas', title: sharedTitle, access });
            }
            this.switchTab('canvas');
        } else if (rawHash.startsWith('#notes') && rawHash.includes('note=')) {
            const queryPart = rawHash.split('?')[1] || '';
            const params = new URLSearchParams(queryPart);
            const noteParam = params.get('note');
            const access = params.get('access') === 'edit' ? 'edit' : 'view';
            if (noteParam) {
                try {
                    const jsonStr = decodeURIComponent(escape(atob(noteParam)));
                    const shared = JSON.parse(jsonStr);
                    const folderId = this.activeFolderId || (this.folders[0] && this.folders[0].id);
                    const newNote = {
                        id: 'n-shared-' + Date.now().toString(36),
                        folderId,
                        title: shared.title || 'Shared Note',
                        category: shared.category || 'Programming Notes',
                        template: shared.template || 'Classic Notebook',
                        pinned: false,
                        favorite: false,
                        tags: Array.isArray(shared.tags) && shared.tags.length ? shared.tags : ['Shared'],
                        color: shared.color || '#6366f1',
                        lastEdited: new Date().toISOString(),
                        content: shared.content || '<p><br></p>',
                        drawingData: shared.drawingData || null,
                        flowchart: shared.flowchart || { nodes: [], links: [] },
                        cornellCues: shared.cornellCues || '',
                        cornellSummary: shared.cornellSummary || '',
                        code: shared.code || '',
                        language: shared.language || 'text',
                        quizzes: [],
                        flashcards: []
                    };
                    if (access === 'edit') {
                        this.notes.unshift(newNote);
                        this.saveToLocalStorage();
                        this.setupSidebarData();
                    }
                    this.activeFolderId = folderId;
                    this.activeNote = newNote;
                    this.editor.sharedAccessMode = access;
                    this.enterSharedOnlyMode({ kind: 'note', title: newNote.title, access });
                } catch (_) {
                    // ignore invalid shared note payload
                }
            }
            this.switchTab('notes');
        } else {
            this.switchTab('dashboard');
        }
    }

    generateShareId() {
        return 'sh_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
    }

    enterSharedOnlyMode({ kind, title, access }) {
        document.body.classList.add('shared-only-mode');
        document.body.dataset.sharedAccess = access;

        let banner = document.getElementById('shared-access-banner');
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'shared-access-banner';
            document.body.prepend(banner);
        }

        const isEdit = access === 'edit';
        const safeTitle = String(title || (kind === 'canvas' ? 'Shared Drawing Canvas' : 'Shared Notebook'))
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        banner.innerHTML = `
            <div class="shared-banner-left">
                <span class="shared-banner-icon"><i data-lucide="${kind === 'canvas' ? 'pen-tool' : 'file-text'}"></i></span>
                <span class="shared-banner-title">${safeTitle}</span>
                <span class="shared-access-badge ${isEdit ? 'is-edit' : 'is-view'}">
                    <i data-lucide="${isEdit ? 'pencil' : 'eye'}"></i>
                    <span>${isEdit ? 'Can Edit' : 'View Only'}</span>
                </span>
            </div>
            <div class="shared-banner-right">
                <button type="button" class="btn btn-secondary btn-sm" id="btn-exit-shared-mode">
                    <i data-lucide="external-link"></i>
                    <span>Open Full StudentHub</span>
                </button>
            </div>
        `;
        if (typeof lucide !== 'undefined') lucide.createIcons({ nodes: [banner] });

        const exitBtn = banner.querySelector('#btn-exit-shared-mode');
        if (exitBtn) {
            exitBtn.addEventListener('click', () => this.exitSharedOnlyMode());
        }
    }

    exitSharedOnlyMode() {
        document.body.classList.remove('shared-only-mode');
        delete document.body.dataset.sharedAccess;
        this.canvasBoard.sharedAccessMode = null;
        this.editor.sharedAccessMode = null;
        const banner = document.getElementById('shared-access-banner');
        if (banner) banner.remove();
        window.history.replaceState(null, '', window.location.pathname + '#notes');
        this.switchTab(this.activeTab || 'notes');
    }

    openShareModal({ title, typeLabel, buildUrl }) {
        const existing = document.getElementById('shared-link-modal-backdrop');
        if (existing) existing.remove();

        let access = 'view';
        let shareId = this.generateShareId();

        const safeTitle = String(title || typeLabel || 'Item')
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

        const backdrop = document.createElement('div');
        backdrop.id = 'shared-link-modal-backdrop';
        backdrop.className = 'shared-modal-backdrop';
        backdrop.innerHTML = `
            <div class="shared-modal-card" role="dialog" aria-modal="true" aria-label="Share ${safeTitle}">
                <div class="shared-modal-header">
                    <div style="display:flex;align-items:center;gap:8px;">
                        <i data-lucide="share-2" style="width:18px;height:18px;color:#4f46e5;"></i>
                        <h3 style="margin:0;font-size:1rem;font-weight:700;">Share "${safeTitle}"</h3>
                    </div>
                    <button type="button" class="icon-btn" id="shared-modal-close" title="Close"><i data-lucide="x"></i></button>
                </div>

                <div class="shared-modal-body">
                    <div class="shared-modal-section-label">Link Access Permission</div>
                    <div class="shared-access-options">
                        <label class="shared-access-option active" data-access="view">
                            <input type="radio" name="share-access-level" value="view" checked>
                            <div class="shared-access-opt-icon"><i data-lucide="eye"></i></div>
                            <div class="shared-access-opt-text">
                                <strong>Anyone with the link can view</strong>
                                <span>Read-only access to this ${typeLabel} only</span>
                            </div>
                        </label>
                        <label class="shared-access-option" data-access="edit">
                            <input type="radio" name="share-access-level" value="edit">
                            <div class="shared-access-opt-icon"><i data-lucide="pencil"></i></div>
                            <div class="shared-access-opt-text">
                                <strong>Anyone with the link can edit</strong>
                                <span>Full editing access to this ${typeLabel} only</span>
                            </div>
                        </label>
                    </div>

                    <div class="shared-modal-section-label" style="margin-top:14px;">Unique Shareable Link</div>
                    <div class="shared-link-row">
                        <input type="text" id="shared-link-url-input" readonly value="">
                        <button type="button" class="btn btn-primary btn-sm" id="shared-link-copy-btn">
                            <i data-lucide="copy"></i>
                            <span>Copy Link</span>
                        </button>
                    </div>
                    <div class="shared-link-meta" id="shared-link-meta"></div>
                </div>
            </div>
        `;

        document.body.appendChild(backdrop);
        if (typeof lucide !== 'undefined') lucide.createIcons({ nodes: [backdrop] });

        const urlInput = backdrop.querySelector('#shared-link-url-input');
        const copyBtn = backdrop.querySelector('#shared-link-copy-btn');
        const metaEl = backdrop.querySelector('#shared-link-meta');
        const closeBtn = backdrop.querySelector('#shared-modal-close');

        const refreshLink = () => {
            const url = buildUrl(access, shareId);
            urlInput.value = url;
            metaEl.textContent = `Unique ID: ${shareId} • Permission: ${access === 'edit' ? 'Can Edit' : 'View Only'}`;
        };
        refreshLink();

        backdrop.querySelectorAll('.shared-access-option').forEach(opt => {
            opt.addEventListener('click', () => {
                const chosen = opt.getAttribute('data-access');
                if (chosen === access) return;
                access = chosen;
                shareId = this.generateShareId();
                backdrop.querySelectorAll('.shared-access-option').forEach(o => {
                    o.classList.toggle('active', o.getAttribute('data-access') === access);
                    const radio = o.querySelector('input[type="radio"]');
                    if (radio) radio.checked = o.getAttribute('data-access') === access;
                });
                refreshLink();
            });
        });

        copyBtn.addEventListener('click', async () => {
            const text = urlInput.value;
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
                urlInput.select();
                try { copied = document.execCommand('copy'); } catch (_) { copied = false; }
            }
            const label = copyBtn.querySelector('span');
            if (label) {
                label.textContent = copied ? 'Copied!' : 'Selected';
                setTimeout(() => { label.textContent = 'Copy Link'; }, 2000);
            }
        });

        const close = () => {
            document.removeEventListener('keydown', onKey);
            backdrop.remove();
        };
        const onKey = (e) => {
            if (e.key === 'Escape') close();
        };
        closeBtn.addEventListener('click', close);
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) close();
        });
        document.addEventListener('keydown', onKey);
    }

    setupNavigation() {
        this.navBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                this.navBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                
                const tab = btn.getAttribute('data-tab');
                if (tab === 'notes') {
                    this.activeFolderId = null;
                    this.activeNote = null;
                    const folders = document.querySelectorAll('.folder-item');
                    folders.forEach(f => f.classList.remove('active'));
                }
                this.switchTab(tab);
            });
        });
    }

    switchTab(tab) {
        this.activeTab = tab;
        this.viewport.innerHTML = ''; // Clear viewport

        // Sync sidebar active class
        this.navBtns.forEach(btn => {
            const btnTab = btn.getAttribute('data-tab');
            btn.classList.toggle('active', btnTab === tab);
        });

        // Show "Smart Import" and "New Note" only while using Notebook Workspace
        const showNoteActions = tab === 'notes';
        const importBtn = document.getElementById('btn-import-file');
        const createNoteBtn = document.getElementById('btn-create-note');
        if (importBtn) importBtn.classList.toggle('hidden', !showNoteActions);
        if (createNoteBtn) createNoteBtn.classList.toggle('hidden', !showNoteActions);

        // Load view layout
        if (tab === 'dashboard') {
            this.dashboard.render(this.viewport);
        } else if (tab === 'notes') {
            this.editor.render(this.viewport);
        } else if (tab === 'cheatsheet') {
            this.renderCheatsheet(this.viewport);
        } else if (tab === 'flashcards') {
            this.studyHub.renderFlashcards(this.viewport);
        } else if (tab === 'canvas') {
            this.canvasBoard.render(this.viewport);
        }
        
        if (typeof lucide !== 'undefined') {
            lucide.createIcons();
        }
    }

    renderCheatsheet(container) {
        // Create templates for Cheatsheet cards
        const renderCardIcon = (type) => {
            if (type === 'pdf') {
                return `<i data-lucide="file-text" style="color: #ef4444; width: 28px; height: 28px;"></i>`;
            } else if (type === 'word') {
                return `<i data-lucide="file-text" style="color: #3b82f6; width: 28px; height: 28px;"></i>`;
            } else if (type === 'image') {
                return `<i data-lucide="image" style="color: #10b981; width: 28px; height: 28px;"></i>`;
            } else {
                return `<i data-lucide="edit-3" style="color: #f59e0b; width: 28px; height: 28px;"></i>`;
            }
        };

        const gridHtml = this.cheatsheets.length > 0 ? this.cheatsheets.map(cs => `
            <div class="notebook-binder-card" style="height: auto; flex-direction: column; padding: 18px; display: flex; gap: 12px; border-top: 4px solid ${cs.type === 'pdf' ? '#ef4444' : (cs.type === 'image' ? '#10b981' : '#f59e0b')};" data-id="${cs.id}">
                <div style="display: flex; align-items: flex-start; gap: 10px;">
                    <div style="width: 44px; height: 44px; border-radius: var(--radius-sm); background: var(--bg-input); display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                        ${renderCardIcon(cs.type)}
                    </div>
                    <div style="flex: 1; overflow: hidden;">
                        <h4 style="font-size: 0.9rem; font-weight: 700; color: var(--text-main); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-bottom: 2px;" title="${cs.name}">${cs.name}</h4>
                        <div style="display: flex; gap: 8px; font-size: 0.7rem; color: var(--text-muted); font-weight: 600;">
                            <span>${cs.type.toUpperCase()}</span>
                            <span>•</span>
                            <span>${cs.size}</span>
                        </div>
                    </div>
                </div>
                
                ${cs.type === 'image' && cs.data.startsWith('data:') ? `
                    <div style="width: 100%; height: 90px; border-radius: var(--radius-sm); overflow: hidden; background-color: var(--bg-input); border: 1px solid var(--border-color);">
                        <img src="${cs.data}" style="width: 100%; height: 100%; object-fit: cover;" />
                    </div>
                ` : ''}

                <div style="display: flex; justify-content: space-between; align-items: center; margin-top: auto; border-top: 1px solid var(--border-color); padding-top: 12px;">
                    <span style="font-size: 0.65rem; color: var(--text-muted); font-weight: 500;">Added ${cs.date}</span>
                    <div style="display: flex; gap: 6px;">
                        <button class="btn btn-secondary btn-sm btn-view-cs" data-id="${cs.id}" style="padding: 4px 8px; font-size: 0.75rem;">
                            View
                        </button>
                        <button class="icon-btn btn-delete-cs" data-id="${cs.id}" style="color: var(--color-accent); padding: 4px;" title="Delete Cheatsheet">
                            <i data-lucide="trash-2" style="width: 14px; height: 14px;"></i>
                        </button>
                    </div>
                </div>
            </div>
        `).join('') : `
            <div style="grid-column: 1 / -1; padding: 60px 40px; text-align: center; color: var(--text-muted); background: var(--bg-card); border: 1px dashed var(--border-color); border-radius: var(--radius-lg);">
                <i data-lucide="help-circle" style="width: 48px; height: 48px; margin-bottom: 12px; color: var(--color-primary); opacity: 0.7;"></i>
                <h4 style="font-weight: 700; color: var(--text-main); font-size: 1rem;">No cheatsheets in your vault</h4>
                <p style="font-size: 0.8rem; margin-top: 4px; max-width: 320px; margin-left: auto; margin-right: auto;">Upload reference documents or write your own custom study cards to review them anytime.</p>
            </div>
        `;

        container.innerHTML = `
            <div style="max-width: 960px; margin: 0 auto; display: flex; flex-direction: column; gap: 24px; padding-top: 10px;">
                <!-- Header Block -->
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;">
                    <div style="display: flex; align-items: center; gap: 12px;">
                        <div style="width: 42px; height: 42px; background: linear-gradient(135deg, var(--color-primary), var(--color-secondary)); border-radius: var(--radius-md); display: flex; align-items: center; justify-content: center; color: white;">
                            <i data-lucide="help-circle" style="width: 22px; height: 22px;"></i>
                        </div>
                        <div>
                            <h2 style="font-size: 1.5rem; font-weight: 800; color: var(--text-main); line-height: 1.2;">Cheatsheet Vault</h2>
                            <p style="font-size: 0.85rem; color: var(--text-muted); margin-top: 2px;">Your personal reference repository. Upload files or create quick reference notes.</p>
                        </div>
                    </div>

                    <div style="display: flex; gap: 10px; align-items: center;">
                        <button class="btn btn-secondary" id="btn-create-cheatsheet">
                            <i data-lucide="edit-3" style="width: 16px; height: 16px;"></i>Write Custom Note
                        </button>
                        <button class="btn btn-primary" id="btn-upload-cheatsheet">
                            <i data-lucide="upload-cloud" style="width: 16px; height: 16px;"></i>Upload File (PDF/Doc/Img)
                        </button>
                        <input type="file" id="cheatsheet-file-input" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.txt" style="display: none;" />
                    </div>
                </div>

                <!-- Main Card Grid -->
                <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 24px;">
                    ${gridHtml}
                </div>
            </div>

            <!-- Modal for Creating Cheatsheet -->
            <div id="cs-modal-backdrop" class="modal-backdrop hidden" style="display: flex; align-items: center; justify-content: center;">
                <div class="modal" style="position: relative; top: auto; left: auto; transform: none; width: 450px;">
                    <div class="modal-header">
                        <h3 style="font-weight: 700; color: var(--text-main); font-size: 1rem;">Create Custom Cheatsheet</h3>
                        <button class="modal-close" id="btn-close-cs-modal"><i data-lucide="x"></i></button>
                    </div>
                    <div class="modal-body" style="display: flex; flex-direction: column; gap: 14px;">
                        <div style="display: flex; flex-direction: column; gap: 6px;">
                            <label style="font-size: 0.7rem; font-weight: 700; color: var(--text-muted);">CHEATSHEET TITLE</label>
                            <input type="text" id="cs-modal-title" placeholder="e.g. SQL Syntax Cheat Sheet" style="padding: 8px 12px; border: 1px solid var(--border-color); border-radius: var(--radius-sm); background: var(--bg-input); color: var(--text-main); font-size: 0.85rem; outline: none; width: 100%;" />
                        </div>
                        <div style="display: flex; flex-direction: column; gap: 6px;">
                            <label style="font-size: 0.7rem; font-weight: 700; color: var(--text-muted);">CONTENT (NOTES / FORMULAS)</label>
                            <textarea id="cs-modal-content" placeholder="Type or paste your formulas and definitions here..." rows="8" style="padding: 8px 12px; border: 1px solid var(--border-color); border-radius: var(--radius-sm); background: var(--bg-input); color: var(--text-main); font-size: 0.85rem; outline: none; resize: vertical; width: 100%; font-family: var(--font-mono);"></textarea>
                        </div>
                        <button class="btn btn-primary" id="btn-save-cs-modal" style="width: 100%; justify-content: center; margin-top: 8px;">
                            Save Cheatsheet
                        </button>
                    </div>
                </div>
            </div>

            <!-- Viewer Modal Dialog -->
            <div id="cs-viewer-backdrop" class="modal-backdrop hidden" style="display: flex; align-items: center; justify-content: center;">
                <div class="modal" style="position: relative; top: auto; left: auto; transform: none; width: 600px; max-width: 90%;">
                    <div class="modal-header">
                        <h3 id="cs-viewer-title" style="font-weight: 700; color: var(--text-main); font-size: 1rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 400px;">Cheatsheet Viewer</h3>
                        <button class="modal-close" id="btn-close-cs-viewer"><i data-lucide="x"></i></button>
                    </div>
                    <div class="modal-body" id="cs-viewer-body" style="padding: 20px; overflow-y: auto; max-height: 480px;">
                        <!-- Injected dynamically -->
                    </div>
                </div>
            </div>
        `;

        lucide.createIcons();

        // 1. Upload file handlers
        const fileBtn = container.querySelector('#btn-upload-cheatsheet');
        const fileInput = container.querySelector('#cheatsheet-file-input');
        
        if (fileBtn && fileInput) {
            fileBtn.addEventListener('click', () => fileInput.click());
            
            fileInput.addEventListener('change', () => {
                if (fileInput.files.length > 0) {
                    const file = fileInput.files[0];
                    const reader = new FileReader();
                    
                    reader.onload = (e) => {
                        const type = file.type.includes('image') ? 'image' : (file.name.endsWith('.pdf') ? 'pdf' : (file.name.endsWith('.doc') || file.name.endsWith('.docx') ? 'word' : 'text'));
                        const size = file.size > 1024 * 1024 ? (file.size / (1024 * 1024)).toFixed(1) + ' MB' : (file.size / 1024).toFixed(0) + ' KB';
                        
                        const newCs = {
                            id: 'cs-' + Date.now(),
                            name: file.name,
                            type: type,
                            size: size,
                            date: new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
                            data: e.target.result // base64 string
                        };
                        
                        this.cheatsheets.unshift(newCs);
                        this.saveToLocalStorage();
                        this.renderCheatsheet(container); // Refresh
                    };
                    
                    reader.readAsDataURL(file);
                }
            });
        }

        // 2. Custom creation modal handlers
        const createBtn = container.querySelector('#btn-create-cheatsheet');
        const modalBackdrop = container.querySelector('#cs-modal-backdrop');
        const closeCsModalBtn = container.querySelector('#btn-close-cs-modal');
        const saveCsModalBtn = container.querySelector('#btn-save-cs-modal');

        if (createBtn) {
            createBtn.addEventListener('click', () => {
                modalBackdrop.classList.remove('hidden');
            });
        }
        if (closeCsModalBtn) {
            closeCsModalBtn.addEventListener('click', () => {
                modalBackdrop.classList.add('hidden');
            });
        }
        if (saveCsModalBtn) {
            saveCsModalBtn.addEventListener('click', () => {
                const titleInput = container.querySelector('#cs-modal-title');
                const contentInput = container.querySelector('#cs-modal-content');
                const title = titleInput.value.trim();
                const content = contentInput.value.trim();

                if (title && content) {
                    const newCs = {
                        id: 'cs-' + Date.now(),
                        name: title,
                        type: 'text',
                        size: (new Blob([content]).size / 1024).toFixed(1) + ' KB',
                        date: new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
                        data: content
                    };

                    this.cheatsheets.unshift(newCs);
                    this.saveToLocalStorage();

                    // reset modal
                    titleInput.value = '';
                    contentInput.value = '';
                    modalBackdrop.classList.add('hidden');

                    this.renderCheatsheet(container); // Refresh
                } else {
                    alert('Please fill out both the title and text content!');
                }
            });
        }

        // 3. Item action handlers
        container.querySelectorAll('.btn-view-cs').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-id');
                const cs = this.cheatsheets.find(item => item.id === id);
                if (cs) {
                    const viewerBackdrop = container.querySelector('#cs-viewer-backdrop');
                    const viewerTitle = container.querySelector('#cs-viewer-title');
                    const viewerBody = container.querySelector('#cs-viewer-body');
                    
                    viewerTitle.textContent = cs.name;
                    
                    if (cs.type === 'image') {
                        viewerBody.innerHTML = `
                            <div style="text-align: center;">
                                <img src="${cs.data}" style="max-width: 100%; max-height: 400px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); box-shadow: var(--shadow-sm);" />
                                <div style="margin-top: 16px;">
                                    <a class="btn btn-primary" href="${cs.data}" download="${cs.name}" style="display: inline-flex; width: auto; margin: 0 auto;">
                                        <i data-lucide="download" style="width: 14px; height: 14px;"></i>Download Image
                                    </a>
                                </div>
                            </div>
                        `;
                    } else if (cs.type === 'text') {
                        viewerBody.innerHTML = `
                            <pre style="font-family: var(--font-mono); white-space: pre-wrap; font-size: 0.8rem; line-height: 1.5; color: var(--text-main); background: var(--bg-input); padding: 16px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); max-height: 380px; overflow-y: auto;">${cs.data}</pre>
                            <div style="text-align: right; margin-top: 14px;">
                                <button class="btn btn-secondary btn-sm" id="btn-copy-cs-text" style="display: inline-flex; gap: 4px;">
                                    <i data-lucide="copy" style="width: 12px; height: 12px;"></i>Copy to Clipboard
                                </button>
                            </div>
                        `;
                        
                        // Copy text handler
                        const copyBtn = viewerBody.querySelector('#btn-copy-cs-text');
                        if (copyBtn) {
                            copyBtn.addEventListener('click', () => {
                                navigator.clipboard.writeText(cs.data);
                                copyBtn.innerHTML = `<i data-lucide="check" style="width: 12px; height: 12px;"></i>Copied!`;
                                setTimeout(() => {
                                    copyBtn.innerHTML = `<i data-lucide="copy" style="width: 12px; height: 12px;"></i>Copy to Clipboard`;
                                    lucide.createIcons();
                                }, 1500);
                                lucide.createIcons();
                            });
                        }
                    } else {
                        // PDF or Word documents
                        viewerBody.innerHTML = `
                            <div style="text-align: center; padding: 30px 20px;">
                                <div style="width: 60px; height: 60px; border-radius: 50%; background: var(--bg-input); display: flex; align-items: center; justify-content: center; margin: 0 auto 16px auto;">
                                    <i data-lucide="file-text" style="width: 32px; height: 32px; color: ${cs.type === 'pdf' ? '#ef4444' : '#3b82f6'};"></i>
                                </div>
                                <h4 style="font-size: 1rem; font-weight: 700; color: var(--text-main); margin-bottom: 6px;">${cs.name}</h4>
                                <p style="font-size: 0.8rem; color: var(--text-muted); margin-bottom: 24px;">This file type (${cs.type.toUpperCase()}) cannot be rendered directly in the browser viewer.</p>
                                <a class="btn btn-primary" href="${cs.data}" download="${cs.name}" style="display: inline-flex; width: auto; margin: 0 auto; gap: 8px;">
                                    <i data-lucide="download-cloud" style="width: 16px; height: 16px;"></i>Download to Open File
                                </a>
                            </div>
                        `;
                    }
                    
                    lucide.createIcons();
                    viewerBackdrop.classList.remove('hidden');
                    
                    // Close viewer triggers
                    const closeViewerBtn = container.querySelector('#btn-close-cs-viewer');
                    if (closeViewerBtn) {
                        closeViewerBtn.addEventListener('click', () => {
                            viewerBackdrop.classList.add('hidden');
                        });
                    }
                }
            });
        });

        container.querySelectorAll('.btn-delete-cs').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.getAttribute('data-id');
                if (confirm('Are you sure you want to delete this cheatsheet from your vault?')) {
                    this.cheatsheets = this.cheatsheets.filter(item => item.id !== id);
                    this.saveToLocalStorage();
                    this.renderCheatsheet(container); // Refresh
                }
            });
        });
    }

    setupSidebarData() {
        // Folders list
        const folderList = document.getElementById('folder-list');
        if (!folderList) return;

        folderList.innerHTML = this.folders.map(folder => `
            <li class="folder-item" data-id="${folder.id}" style="display: flex; justify-content: space-between; align-items: center; width: 100%; padding-right: 6px;">
                <div class="folder-meta" style="display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="${folder.icon || 'folder'}"></i>
                    <span>${folder.name}</span>
                </div>
                <button class="icon-btn btn-delete-folder" data-id="${folder.id}" title="Delete Notebook" style="padding: 4px; border: none; background: transparent; cursor: pointer; color: var(--color-accent); opacity: 0.5; transition: opacity 0.15s; display: flex; align-items: center;">
                    <i data-lucide="trash-2" style="width: 12px; height: 12px;"></i>
                </button>
            </li>
        `).join('');

        if (typeof lucide !== 'undefined') {
            lucide.createIcons();
        }

        // Bind folder delete clicks
        folderList.querySelectorAll('.btn-delete-folder').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation(); // Avoid triggering folder selection click
                const folderId = btn.getAttribute('data-id');
                const folder = this.folders.find(f => f.id === folderId);
                if (folder) {
                    const notesCount = this.notes.filter(n => n.folderId === folderId).length;
                    const confirmMsg = `Are you sure you want to delete the notebook "${folder.name}" completely?\nThis will permanently delete the folder and all its ${notesCount} notes!`;
                    if (confirm(confirmMsg)) {
                        // Delete folder
                        this.folders = this.folders.filter(f => f.id !== folderId);
                        
                        // Delete notes
                        this.notes = this.notes.filter(n => n.folderId !== folderId);
                        
                        // Reset active states
                        if (this.activeFolderId === folderId) {
                            this.activeFolderId = null;
                        }
                        if (this.activeNote && this.activeNote.folderId === folderId) {
                            this.activeNote = null;
                        }
                        
                        // Save changes
                        this.saveToLocalStorage();
                        
                        // Re-render
                        this.setupSidebarData();
                        this.switchTab('dashboard');
                    }
                }
            });
            
            // Hover effect to light up trash can
            btn.addEventListener('mouseenter', () => btn.style.opacity = '1');
            btn.addEventListener('mouseleave', () => btn.style.opacity = '0.5');
        });

        folderList.querySelectorAll('.folder-item').forEach(item => {
            item.addEventListener('click', () => {
                folderList.querySelectorAll('.folder-item').forEach(i => i.classList.remove('active'));
                item.classList.add('active');
                
                this.activeFolderId = item.getAttribute('data-id');
                this.activeTag = null;
                
                // Automatically find and open the first note inside this folder
                const folderNotes = this.notes.filter(n => n.folderId === this.activeFolderId);
                if (folderNotes.length > 0) {
                    this.activeNote = folderNotes[0];
                } else {
                    this.activeNote = null;
                }
                
                // Route to Notes list
                this.switchTab('notes');
                this.editor.filterNotesList();
            });
        });


    }

    setupFolderCreation() {
        if (this.btnAddFolder) {
            this.btnAddFolder.addEventListener('click', (e) => {
                e.stopPropagation();
                const folderName = prompt('Enter name for the new folder:');
                if (folderName && folderName.trim()) {
                    const newFolder = {
                        id: 'f-' + Date.now(),
                        name: folderName.trim(),
                        icon: 'folder'
                    };
                    this.folders.push(newFolder);
                    this.saveToLocalStorage();
                    this.setupSidebarData();
                }
            });
        }
    }



    setupThemeToggle() {
        if (!this.btnThemeToggle) return;
        
        const syncIcons = () => {
            const isDark = document.body.classList.contains('theme-dark');
            const darkIcon = this.btnThemeToggle.querySelector('.dark-icon');
            const lightIcon = this.btnThemeToggle.querySelector('.light-icon');
            if (darkIcon && lightIcon) {
                if (isDark) {
                    darkIcon.classList.add('hidden');
                    lightIcon.classList.remove('hidden');
                } else {
                    darkIcon.classList.remove('hidden');
                    lightIcon.classList.add('hidden');
                }
            }
        };
        syncIcons();

        this.btnThemeToggle.addEventListener('click', () => {
            const isDark = document.body.classList.contains('theme-dark');
            if (isDark) {
                document.body.classList.remove('theme-dark');
                document.body.classList.add('theme-light');
                localStorage.setItem('siteTheme', 'light');
                document.documentElement.setAttribute('data-theme', 'light');
            } else {
                document.body.classList.remove('theme-light');
                document.body.classList.add('theme-dark');
                localStorage.setItem('siteTheme', 'dark');
                document.documentElement.setAttribute('data-theme', 'dark');
            }
            syncIcons();
        });
    }

    setupNoteCreation() {
        this.btnCreateNote.addEventListener('click', () => {
            const newNote = {
                id: 'n-' + Date.now() + '-' + Math.floor(Math.random() * 10000),
                folderId: this.activeFolderId || this.folders[0].id,
                title: 'Untitled Note',
                category: 'Programming Notes',
                template: 'Classic Notebook',
                pinned: false,
                favorite: false,
                tags: ['General'],
                color: '#6366f1',
                lastEdited: new Date().toISOString(),
                content: '<h3>Start writing here...</h3><p>Use the templates or drawing canvas to capture your ideas.</p>',
                code: '// Write code here',
                language: 'javascript',
                complexity: {
                    time: 'O(1)',
                    space: 'O(1)',
                    best: 'O(1)',
                    average: 'O(1)',
                    worst: 'O(1)',
                    stable: 'Yes',
                    recursive: 'Iterative',
                    inplace: 'In-place',
                    difficulty: 'Easy',
                    frequency: '10%',
                    applications: 'General operations',
                    tips: 'Write simple readable variables.'
                },
                flowchart: { nodes: [], links: [] },
                quizzes: [],
                flashcards: []
            };

            this.notes.unshift(newNote);
            this.activeNote = newNote;
            this.stats.notesCreated++;
            this.saveToLocalStorage();
            
            // Re-render sidebar details & open note
            this.setupSidebarData();
            this.switchTab('notes');
            this.editor.loadNote(newNote);
        });
    }

    setupSearch() {
        this.searchBar.addEventListener('input', () => {
            const query = this.searchBar.value.toLowerCase().trim();
            
            // Auto switch tabs to notes when starting to search from other pages
            if (query && this.activeTab !== 'notes') {
                this.activeTab = 'notes';
                this.navBtns.forEach(btn => {
                    btn.classList.toggle('active', btn.getAttribute('data-tab') === 'notes');
                });
            }
            
            if (this.activeTab === 'notes') {
                this.editor.render(this.viewport, query);
            }
        });
    }

    saveImportCursor() {
        const textEdit = document.getElementById('note-text-edit');
        const sel = window.getSelection();
        if (textEdit && sel && sel.rangeCount > 0 && textEdit.contains(sel.anchorNode)) {
            this.savedImportRange = sel.getRangeAt(0).cloneRange();
        } else {
            this.savedImportRange = null;
        }
    }

    openImportModal(preferredMode = null) {
        const hasOpenNote = !!(this.activeNote && document.getElementById('note-text-edit'));
        const mode = (preferredMode === 'current' && hasOpenNote)
            ? 'current'
            : (preferredMode === 'new' ? 'new' : (hasOpenNote ? 'current' : 'new'));

        this.importTargetMode = mode;

        if (this.importDestGroup) {
            this.importDestGroup.classList.toggle('hidden', !hasOpenNote);
        }
        if (this.importCurrentNoteName && this.activeNote) {
            this.importCurrentNoteName.textContent = this.activeNote.title || 'Untitled Note';
        }
        if (this.importDestCurrent) this.importDestCurrent.checked = mode === 'current';
        if (this.importDestNew) this.importDestNew.checked = mode === 'new';
        if (this.importDestCurrentLabel) this.importDestCurrentLabel.classList.toggle('active', mode === 'current');
        if (this.importDestNewLabel) this.importDestNewLabel.classList.toggle('active', mode === 'new');

        // Always reset dropzone/loader so Smart Import is usable at any time
        this.importLoader.classList.add('hidden');
        this.importDropzone.classList.remove('hidden');
        this.importDropzone.classList.remove('drag-over');
        this.filePicker.value = '';

        this.importBackdrop.classList.remove('hidden');
        this.importModal.classList.remove('hidden');
    }

    setupImportModal() {
        const toggleModal = (show) => {
            if (show) {
                this.openImportModal();
                return;
            }
            this.importBackdrop.classList.add('hidden');
            this.importModal.classList.add('hidden');
            this.importLoader.classList.add('hidden');
            this.importDropzone.classList.remove('hidden');
            this.importDropzone.classList.remove('drag-over');
            this.filePicker.value = '';
        };

        const syncDestRadios = () => {
            const isCurrent = this.importDestCurrent && this.importDestCurrent.checked;
            this.importTargetMode = isCurrent ? 'current' : 'new';
            if (this.importDestCurrentLabel) this.importDestCurrentLabel.classList.toggle('active', isCurrent);
            if (this.importDestNewLabel) this.importDestNewLabel.classList.toggle('active', !isCurrent);
        };

        if (this.importDestCurrent) this.importDestCurrent.addEventListener('change', syncDestRadios);
        if (this.importDestNew) this.importDestNew.addEventListener('change', syncDestRadios);

        this.btnImport.addEventListener('mousedown', () => this.saveImportCursor());
        this.btnImport.addEventListener('click', () => this.openImportModal());
        this.btnCloseImport.addEventListener('click', () => toggleModal(false));
        this.importBackdrop.addEventListener('click', () => toggleModal(false));

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !this.importModal.classList.contains('hidden')) {
                toggleModal(false);
            }
        });

        this.filePicker.addEventListener('click', (e) => {
            e.stopPropagation();
        });

        this.importDropzone.addEventListener('click', (e) => {
            if (e.target === this.filePicker) return;
            this.filePicker.value = '';
            this.filePicker.click();
        });

        this.importDropzone.addEventListener('dragover', (e) => {
            e.preventDefault();
            this.importDropzone.classList.add('drag-over');
        });
        this.importDropzone.addEventListener('dragleave', () => {
            this.importDropzone.classList.remove('drag-over');
        });
        this.importDropzone.addEventListener('drop', (e) => {
            e.preventDefault();
            this.importDropzone.classList.remove('drag-over');
            if (e.dataTransfer && e.dataTransfer.files.length > 0) {
                this.processImportBatch(Array.from(e.dataTransfer.files));
            }
        });

        this.filePicker.addEventListener('change', () => {
            if (this.filePicker.files.length > 0) {
                const files = Array.from(this.filePicker.files);
                this.filePicker.value = '';
                this.processImportBatch(files);
            }
        });
    }

    async processImportBatch(files) {
        const list = Array.from(files || []).filter(Boolean);
        if (list.length === 0) return;

        this.importDropzone.classList.add('hidden');
        this.importLoader.classList.remove('hidden');
        const loaderText = document.getElementById('import-loader-text');

        try {
            for (let i = 0; i < list.length; i++) {
                if (loaderText) {
                    loaderText.textContent = list.length > 1
                        ? `Importing (${i + 1}/${list.length}): ${list[i].name}...`
                        : `Importing ${list[i].name}...`;
                }
                await this.processImport(list[i], { manageModal: false });
            }

            if (typeof confetti !== 'undefined') {
                confetti({
                    particleCount: 60,
                    spread: 40,
                    origin: { y: 0.6 }
                });
            }
        } finally {
            this.importBackdrop.classList.add('hidden');
            this.importModal.classList.add('hidden');
            this.importLoader.classList.add('hidden');
            this.importDropzone.classList.remove('hidden');
            this.importDropzone.classList.remove('drag-over');
            this.filePicker.value = '';
        }
    }

    async processImport(file, { manageModal = true } = {}) {
        if (manageModal) {
            this.importDropzone.classList.add('hidden');
            this.importLoader.classList.remove('hidden');
        }

        const escapeHtml = (str) => String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        const formatSize = (bytes) => {
            if (!bytes || bytes < 1024) return `${bytes || 0} B`;
            if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
            return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
        };
        const buildAttachmentCard = async (targetFile, ext) => {
            let href = '';
            if (targetFile.size <= 2 * 1024 * 1024) {
                href = await new Promise((resolve) => {
                    const reader = new FileReader();
                    reader.onload = (e) => resolve(e.target.result || '');
                    reader.onerror = () => resolve('');
                    reader.readAsDataURL(targetFile);
                });
            }
            if (!href && typeof URL !== 'undefined' && URL.createObjectURL) {
                href = URL.createObjectURL(targetFile);
            }
            const safeName = escapeHtml(targetFile.name);
            const safeType = escapeHtml((ext || targetFile.type || 'FILE').toUpperCase());
            return `<div class="imported-file-card" contenteditable="false"><div class="imported-file-meta"><span class="imported-file-badge">${safeType}</span><span class="imported-file-name">${safeName}</span><span class="imported-file-size">${formatSize(targetFile.size)}</span></div>${href ? `<a class="imported-file-download" href="${href}" download="${safeName}">Download</a>` : ''}</div>`;
        };

        let rawText = '';
        const fileName = file.name || 'Imported File';
        const fileExt = fileName.includes('.') ? fileName.split('.').pop().toLowerCase() : '';
        const imageExts = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'ico', 'avif'];
        const codeExts = ['js', 'jsx', 'ts', 'tsx', 'py', 'java', 'c', 'cpp', 'cc', 'h', 'hpp', 'cs', 'go', 'rs', 'rb', 'php', 'sql', 'html', 'htm', 'css', 'scss', 'json', 'xml', 'yaml', 'yml', 'toml', 'ini', 'sh', 'bat', 'ps1'];
        const isImage = (file.type && file.type.startsWith('image/')) || imageExts.includes(fileExt);
        const API_BASE = (window.location.protocol === 'file:' || window.location.port === '8000' || window.location.port === '8001' || window.location.port === '8002' || window.location.port === '5500') 
            ? 'http://localhost:3008' 
            : '';

        const formatDocumentText = (text) => {
            if (!text) return '';
            if (text.includes('<p>') || text.includes('<h3>') || text.includes('<h4>') || text.includes('<ul>')) {
                return text;
            }
            const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
            const paragraphs = normalized.split(/\n\s*\n/);
            return paragraphs.map(p => {
                const clean = p.trim();
                if (!clean) return '';
                const safe = escapeHtml(clean).replace(/\n/g, '<br>');
                return `<p style="margin-bottom: 1em; line-height: 1.6;">${safe}</p>`;
            }).filter(Boolean).join('\n') || `<div>${escapeHtml(text)}</div>`;
        };

        const looksLikeText = (str) => {
            if (!str) return true;
            const sample = str.slice(0, 2000);
            let suspicious = 0;
            for (let i = 0; i < sample.length; i++) {
                const code = sample.charCodeAt(i);
                if (code === 0 || (code < 9) || (code > 13 && code < 32)) {
                    suspicious++;
                }
            }
            return (suspicious / sample.length) < 0.05;
        };

        let parsedSuccessfully = false;

        // 1. Try backend server-side parser (/api/upload) first for office documents (skip on file:///)
        if (window.location.protocol !== 'file:' && ['pdf', 'docx', 'pptx', 'xlsx', 'csv', 'doc'].includes(fileExt)) {
            const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const timeoutId = controller ? setTimeout(() => controller.abort(), 2500) : null;
            try {
                const formData = new FormData();
                formData.append('file', file);
                const response = await fetch(API_BASE + '/api/upload', {
                    method: 'POST',
                    body: formData,
                    signal: controller ? controller.signal : undefined
                });
                if (response.ok) {
                    const data = await response.json();
                    if (data.extractedContent && typeof data.extractedContent === 'string' && data.extractedContent.trim()) {
                        rawText = formatDocumentText(data.extractedContent);
                        parsedSuccessfully = true;
                    }
                }
            } catch (netErr) {
                console.warn('Backend document parser endpoint unavailable, switching to client-side fallback:', netErr);
            } finally {
                if (timeoutId) clearTimeout(timeoutId);
            }
        }

        // 2. Client-side parsers for ANY file type (no restrictions)
        if (!parsedSuccessfully) {
            try {
                if (isImage) {
                    const dataUrl = await new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = (e) => resolve(e.target.result);
                        reader.onerror = () => reject(new Error('Failed to read image file'));
                        reader.readAsDataURL(file);
                    });
                    rawText = `<div class="resizable-image-container" style="max-width: 100%; max-height: 500px;"><img src="${dataUrl}" class="embedded-note-image" alt="${escapeHtml(fileName)}" /></div>`;
                } else if (fileExt === 'pdf' && typeof pdfjsLib !== 'undefined') {
                    const arrayBuffer = await file.arrayBuffer();
                    if (pdfjsLib.GlobalWorkerOptions) {
                        pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
                    }
                    let pdf;
                    try {
                        pdf = await pdfjsLib.getDocument({ data: arrayBuffer.slice(0) }).promise;
                    } catch (workerErr) {
                        console.warn('PDF.js worker failed, retrying on main thread:', workerErr);
                        if (pdfjsLib.GlobalWorkerOptions) {
                            pdfjsLib.GlobalWorkerOptions.workerSrc = '';
                        }
                        pdf = await pdfjsLib.getDocument({ data: arrayBuffer.slice(0) }).promise;
                    }
                    let pdfText = '';
                    for (let i = 1; i <= pdf.numPages; i++) {
                        const page = await pdf.getPage(i);
                        const textContent = await page.getTextContent();
                        let pageRaw = '';
                        textContent.items.forEach(item => {
                            pageRaw += item.str + (item.hasEOL ? '\n' : ' ');
                        });
                        pdfText += `<h4 style="margin-top: 18px; margin-bottom: 8px; color: var(--color-primary); font-weight: 700;">Page ${i}</h4>` + formatDocumentText(pageRaw);
                    }
                    rawText = pdfText || await buildAttachmentCard(file, fileExt);
                } else if (fileExt === 'docx' && typeof mammoth !== 'undefined') {
                    const arrayBuffer = await file.arrayBuffer();
                    const result = await mammoth.convertToHtml({ arrayBuffer });
                    rawText = result.value || await buildAttachmentCard(file, fileExt);
                } else if (codeExts.includes(fileExt)) {
                    const plain = await new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = (e) => resolve(e.target.result);
                        reader.onerror = () => reject(new Error('Failed to read file'));
                        reader.readAsText(file);
                    });
                    rawText = `<pre class="imported-code-block"><code>${escapeHtml(plain)}</code></pre>`;
                } else {
                    const plain = await new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = (e) => resolve(e.target.result);
                        reader.onerror = () => reject(new Error('Failed to read file'));
                        reader.readAsText(file);
                    });
                    if ((file.type && file.type.startsWith('text/')) || looksLikeText(plain)) {
                        rawText = formatDocumentText(plain);
                    } else {
                        rawText = await buildAttachmentCard(file, fileExt);
                    }
                }
            } catch (err) {
                console.error('File import reading error:', err);
                rawText = await buildAttachmentCard(file, fileExt);
            }
        }

        const textEdit = document.getElementById('note-text-edit');
        const insertIntoCurrent = this.importTargetMode === 'current' && this.activeNote && textEdit;

        if (insertIntoCurrent) {
            const safeFileName = escapeHtml(fileName);
            const importHtml = isImage
                ? `${rawText}<p><br></p>`
                : `<div class="imported-doc-block"><hr class="imported-doc-divider"><div class="imported-doc-label">Imported: ${safeFileName}</div>${rawText}</div><p><br></p>`;

            let insertedAtCursor = false;
            if (this.savedImportRange && textEdit.contains(this.savedImportRange.commonAncestorContainer)) {
                try {
                    const range = this.savedImportRange;
                    range.deleteContents();
                    const fragment = range.createContextualFragment(importHtml);
                    const lastNode = fragment.lastChild;
                    range.insertNode(fragment);
                    if (lastNode) {
                        const sel = window.getSelection();
                        const afterRange = document.createRange();
                        afterRange.setStartAfter(lastNode);
                        afterRange.collapse(true);
                        sel.removeAllRanges();
                        sel.addRange(afterRange);
                    }
                    insertedAtCursor = true;
                } catch (rangeErr) {
                    console.warn('Could not insert at saved cursor, appending to note instead:', rangeErr);
                }
            }

            if (!insertedAtCursor) {
                textEdit.insertAdjacentHTML('beforeend', importHtml);
                const blocks = textEdit.querySelectorAll('.imported-doc-block, .resizable-image-container');
                const lastBlock = blocks[blocks.length - 1];
                if (lastBlock) lastBlock.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }

            this.savedImportRange = null;
            this.activeNote.content = textEdit.innerHTML;
            this.activeNote.lastEdited = new Date().toISOString();
            this.saveToLocalStorage(true);
            this.editor.filterNotesList();
        } else {
            const targetFolderId = this.activeFolderId || (this.folders.length > 0 ? this.folders[0].id : 'f-dsa');
            const targetFolder = this.folders.find(f => f.id === targetFolderId);

            const importedNote = {
                id: 'n-' + Date.now() + '-' + Math.floor(Math.random() * 10000),
                folderId: targetFolderId,
                title: fileName,
                category: targetFolder ? targetFolder.name : 'Imported Documents',
                template: 'Classic Notebook',
                pinned: false,
                favorite: false,
                tags: ['Imported', fileExt ? fileExt.toUpperCase() : 'FILE'],
                color: '#6366f1',
                lastEdited: new Date().toISOString(),
                content: rawText,
                code: '',
                language: 'text',
                flowchart: { nodes: [], links: [] },
                flashcards: [],
                cheatsheets: []
            };

            this.notes.unshift(importedNote);
            this.activeFolderId = targetFolderId;
            this.activeNote = importedNote;
            this.stats.notesCreated++;
            this.saveToLocalStorage(true);

            // Reset UI states
            this.setupSidebarData();
            this.switchTab('notes');
            this.editor.loadNote(importedNote);
        }

        if (manageModal) {
            // Close modal
            this.importBackdrop.classList.add('hidden');
            this.importModal.classList.add('hidden');
            this.importLoader.classList.add('hidden');
            this.importDropzone.classList.remove('hidden');
            this.filePicker.value = '';

            // Confetti!
            if (typeof confetti !== 'undefined') {
                confetti({
                    particleCount: 60,
                    spread: 40,
                    origin: { y: 0.6 }
                });
            }
        }
    }

    saveToLocalStorage(manual = false) {
        try {
            localStorage.setItem('studenthub_folders', JSON.stringify(this.folders));
            localStorage.setItem('studenthub_notes', JSON.stringify(this.notes));
            localStorage.setItem('studenthub_cheatsheets', JSON.stringify(this.cheatsheets));
        } catch (storageErr) {
            console.error('Failed to save to localStorage:', storageErr);
            if (manual) {
                alert('Could not save changes: browser storage limit may be full (try removing large embedded images).');
            }
            return;
        }
        
        // Pulse save indicator badge only when manually clicked
        const indicator = document.getElementById('autosave-indicator');
        if (indicator) {
            if (manual) {
                indicator.classList.remove('hidden');
                indicator.classList.remove('saving-fade');
                void indicator.offsetWidth; // Trigger reflow
                indicator.classList.add('saving-fade');
                
                if (this.saveIndicatorTimeout) {
                    clearTimeout(this.saveIndicatorTimeout);
                }
                this.saveIndicatorTimeout = setTimeout(() => {
                    indicator.classList.add('hidden');
                }, 2000);
            }
        }
    }
}

window.app = new App();