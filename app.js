    (function () {
      'use strict';

      /* =====================================================================
         1. CONSTANTES Y ESTADO DE LA APLICACIÓN
         ===================================================================== */
      const BASE_DB_NAME = 'apuntes_clases_db_v1';
      let DB_NAME = BASE_DB_NAME; // cada cuenta usa su propia base local
      let account = null;
      const DB_VERSION = 1;
      const STORE_NOTES = 'notes';
      const STORE_IMAGES = 'images';
      const STORE_META = 'meta';

      const LEGACY_STORAGE_KEY = 'apuntes_cursos_datos_v1';
      const THEME_KEY = 'apuntes_cursos_tema_v1';
      const SYNC_CHANNEL_NAME = 'apuntes_clases_sync_v1';
      const SYNC_PING_KEY = 'apuntes_clases_sync_ping_v1';

      const BACKUP_VERSION = 3;
      const DEBOUNCE_MS = 300;
      const SIDEBAR_PAGE_SIZE = 50;
      const SEARCH_CHUNK_SIZE = 200;
      const BACKUP_REMINDER_MS = 7 * 24 * 60 * 60 * 1000;
      const MAX_IMAGE_WIDTH = 1280;
      const MAX_RAW_GIF_BYTES = 300 * 1024;
      const IMAGE_QUALITY = 0.8;
      const SHORTCUTS_NOTE_ID = 'ayuda_atajos_teclado_v1';
      const SHORTCUTS_NOTE_TITLE = 'Atajos de teclado';
      const SHORTCUTS_META_KEY = 'shortcutsNoteSeeded';
      const SIDEBAR_SORT_META_KEY = 'sidebarSortMode';
      const SIDEBAR_ORDER_META_KEY = 'customNoteOrder';
      const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');

      const PAGE_BREAK_LINE = '<!-- page-break -->';

      const TAB_ID = 'tab_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);

      const state = {
        db: null,                 // Instancia de IndexedDB (null si el navegador la bloquea)
        notes: [],                // Todas las notas en memoria (activas + papelera)
        noteMap: new Map(),       // Acceso O(1) por id
        searchCache: new Map(),   // Caché normalizada de búsqueda por id
        images: {},               // Imágenes cargadas bajo demanda o en memoria
        activeNoteId: null,
        mode: 'edit',             // 'edit' | 'preview'
        view: 'notes',            // 'notes' | 'trash'
        searchQuery: '',
        activeTag: null,
        visibleCount: SIDEBAR_PAGE_SIZE,
        filteredNotes: [],        // Resultado actual (filtrado / buscado) para paginación
        sidebarCollapsed: false,
        mobileSidebarOpen: false,
        sidebarSortMode: 'recent', // 'recent' (por defecto) | 'custom'
        customNoteOrder: [],       // Orden manual de IDs de clases activas (en STORE_META)
        theme: 'dark',
        tocOpen: true,
        saveStatus: 'saved',      // 'saved' | 'saving' | 'error' | 'conflict'
        dirtyNoteId: null,        // ID de la nota con cambios sin guardar en el editor
        expectedRevMap: new Map(),// Última revisión conocida por cada nota en IndexedDB
        conflictInfo: null,       // { noteId, remoteNote }
        lastExportAt: null,
        reminderSnoozed: false,
        saveTimer: null,
        searchTimer: null,
        previewTimer: null,
        searchToken: 0,
        storagePersisted: null,   // true | false | 'unsupported'
        editorSegments: [],       // Segmentos intercalados texto / línea-con-imagen
        activeEditorIndex: -1,    // Índice del bloque enfocado en el editor
        editorRenderedNoteId: null,
        editorRenderedPageIndex: 0,
        editorRenderedKey: '',
        activePageIndexByNote: new Map(), // Hoja activa recordada por clase
        lastPageFlipDir: null,    // 'next' | 'prev' | null
        lastEditCursor: null,
        scrollRestoreToken: 0
      };

      let modalResolve = null;
      let syncChannel = null;
      let draggedNoteId = null;

      /* =====================================================================
         2. REFERENCIAS AL DOM
         ===================================================================== */
      const dom = {
        appShell: document.getElementById('appShell'),
        sidebarBackdrop: document.getElementById('sidebarBackdrop'),
        collapseSidebarBtn: document.getElementById('collapseSidebarBtn'),
        openSidebarBtn: document.getElementById('openSidebarBtn'),
        sidebarScroll: document.getElementById('sidebarScroll'),
        searchInput: document.getElementById('searchInput'),
        searchClearBtn: document.getElementById('searchClearBtn'),
        searchProgress: document.getElementById('searchProgress'),
        sidebarListTitle: document.getElementById('sidebarListTitle'),
        sidebarListCount: document.getElementById('sidebarListCount'),
        sidebarSortBtn: document.getElementById('sidebarSortBtn'),
        emptyTrashBtn: document.getElementById('emptyTrashBtn'),
        newNoteBtn: document.getElementById('newNoteBtn'),
        noteList: document.getElementById('noteList'),
        loadMoreBtn: document.getElementById('loadMoreBtn'),
        tagsSection: document.getElementById('tagsSection'),
        tagFilterList: document.getElementById('tagFilterList'),
        clearTagFilterBtn: document.getElementById('clearTagFilterBtn'),
        trashToggleBtn: document.getElementById('trashToggleBtn'),
        trashToggleLabel: document.getElementById('trashToggleLabel'),
        trashCount: document.getElementById('trashCount'),
        installAppBtn: document.getElementById('installAppBtn'),
        exportJsonBtn: document.getElementById('exportJsonBtn'),
        importJsonBtn: document.getElementById('importJsonBtn'),
        importFileInput: document.getElementById('importFileInput'),
        breadcrumb: document.getElementById('breadcrumb'),
        saveStatus: document.getElementById('saveStatus'),
        editModeBtn: document.getElementById('editModeBtn'),
        previewModeBtn: document.getElementById('previewModeBtn'),
        downloadMdBtn: document.getElementById('downloadMdBtn'),
        shortcutsBtn: document.getElementById('shortcutsBtn'),
        themeToggleBtn: document.getElementById('themeToggleBtn'),
        storageAlertBanner: document.getElementById('storageAlertBanner'),
        storageAlertText: document.getElementById('storageAlertText'),
        storageAlertClose: document.getElementById('storageAlertClose'),
        conflictBanner: document.getElementById('conflictBanner'),
        conflictLoadBtn: document.getElementById('conflictLoadBtn'),
        conflictCopyBtn: document.getElementById('conflictCopyBtn'),
        conflictOverwriteBtn: document.getElementById('conflictOverwriteBtn'),
        backupReminderBanner: document.getElementById('backupReminderBanner'),
        backupReminderText: document.getElementById('backupReminderText'),
        backupReminderExportBtn: document.getElementById('backupReminderExportBtn'),
        backupReminderCloseBtn: document.getElementById('backupReminderCloseBtn'),
        trashNoteBanner: document.getElementById('trashNoteBanner'),
        trashBannerRestoreBtn: document.getElementById('trashBannerRestoreBtn'),
        trashBannerDeleteBtn: document.getElementById('trashBannerDeleteBtn'),
        editorScroll: document.getElementById('editorScroll'),
        noteWorkspace: document.getElementById('noteWorkspace'),
        noteTitleInput: document.getElementById('noteTitleInput'),
        noteTitlePreview: document.getElementById('noteTitlePreview'),
        noteTagsContainer: document.getElementById('noteTagsContainer'),
        noteStats: document.getElementById('noteStats'),
        mdToolbar: document.getElementById('mdToolbar'),
        insertImageInput: document.getElementById('insertImageInput'),
        bookPageStage: document.getElementById('bookPageStage'),
        bookPageHeader: document.getElementById('bookPageHeader'),
        bookPageBadge: document.getElementById('bookPageBadge'),
        pageTitleInput: document.getElementById('pageTitleInput'),
        pageTitlePreview: document.getElementById('pageTitlePreview'),
        noteEditorBlocks: document.getElementById('noteEditorBlocks'),
        noteImagesStrip: document.getElementById('noteImagesStrip'),
        noteToc: document.getElementById('noteToc'),
        noteContentPreview: document.getElementById('noteContentPreview'),
        pageBookBarWrap: document.getElementById('pageBookBarWrap'),
        pageIndexPanel: document.getElementById('pageIndexPanel'),
        pageIndexPanelTitle: document.getElementById('pageIndexPanelTitle'),
        pageIndexAddBtn: document.getElementById('pageIndexAddBtn'),
        pageIndexCloseBtn: document.getElementById('pageIndexCloseBtn'),
        pageIndexList: document.getElementById('pageIndexList'),
        pageBookBar: document.getElementById('pageBookBar'),
        pagePrevBtn: document.getElementById('pagePrevBtn'),
        pageIndicatorWrap: document.getElementById('pageIndicatorWrap'),
        pageNextBtn: document.getElementById('pageNextBtn'),
        pageRenameBtn: document.getElementById('pageRenameBtn'),
        pageAddBtn: document.getElementById('pageAddBtn'),
        pageDeleteBtn: document.getElementById('pageDeleteBtn'),
        emptyState: document.getElementById('emptyState'),
        emptyStateTitle: document.getElementById('emptyStateTitle'),
        emptyStateText: document.getElementById('emptyStateText'),
        emptyStateActions: document.getElementById('emptyStateActions'),
        modalOverlay: document.getElementById('modalOverlay'),
        modalForm: document.getElementById('modalForm'),
        modalTitle: document.getElementById('modalTitle'),
        modalMessage: document.getElementById('modalMessage'),
        modalInput: document.getElementById('modalInput'),
        modalActions: document.getElementById('modalActions'),
        shortcutsOverlay: document.getElementById('shortcutsOverlay'),
        shortcutsModalBody: document.getElementById('shortcutsModalBody'),
        shortcutsCloseBtn: document.getElementById('shortcutsCloseBtn'),
        shortcutsDoneBtn: document.getElementById('shortcutsDoneBtn'),
        lightboxOverlay: document.getElementById('lightboxOverlay'),
        lightboxCloseBtn: document.getElementById('lightboxCloseBtn'),
        lightboxImage: document.getElementById('lightboxImage'),
        lightboxCaption: document.getElementById('lightboxCaption'),
        toastContainer: document.getElementById('toastContainer')
      };

      /* =====================================================================
         3. UTILIDADES GENERALES Y SEGURIDAD
         ===================================================================== */
      function generateId(prefix) {
        return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
      }

      function escapeHtml(text) {
        return String(text)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function sanitizeUrl(rawUrl) {
        const trimmed = String(rawUrl || '').trim();
        if (!trimmed) return null;
        if (trimmed.startsWith('#') || (trimmed.startsWith('/') && !trimmed.startsWith('//')) || trimmed.startsWith('./') || trimmed.startsWith('../')) {
          return trimmed;
        }
        const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
        if (schemeMatch) {
          const scheme = schemeMatch[1].toLowerCase();
          return (scheme === 'http' || scheme === 'https' || scheme === 'mailto') ? trimmed : null;
        }
        return !trimmed.includes(' ') ? 'https://' + trimmed : null;
      }

      function normalizeText(text) {
        return String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      }

      function normalizeTag(raw) {
        return String(raw || '').trim().replace(/^#+/, '').replace(/\s+/g, '-').replace(/[,;]/g, '').toLowerCase().slice(0, 32);
      }

      function slugifyFilename(title, fallback) {
        return normalizeText(title || '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || fallback;
      }

      function formatDate(isoString) {
        const date = new Date(isoString);
        if (Number.isNaN(date.getTime())) return '';
        const now = new Date();
        const time = date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
        if (date.toDateString() === now.toDateString()) return 'Hoy, ' + time;
        return date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
      }

      function countWords(text) {
        const trimmed = String(text || '').trim();
        return trimmed ? trimmed.split(/\s+/).length : 0;
      }

      function isMobile() { return window.matchMedia('(max-width: 768px)').matches; }

      function isSafeImageDataUrl(url) {
        return typeof url === 'string' && /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(url);
      }

      function extractImageIdsFromText(text) {
        const ids = [];
        const seen = new Set();
        const regex = /!\[[^\]]*\]\(img:\/\/([a-zA-Z0-9_-]+)\)/g;
        let match;
        while ((match = regex.exec(String(text || ''))) !== null) {
          if (!seen.has(match[1])) { seen.add(match[1]); ids.push(match[1]); }
        }
        return ids;
      }

      function createSvg(pathMarkup, size) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('width', String(size || 14));
        svg.setAttribute('height', String(size || 14));
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');
        svg.innerHTML = pathMarkup;
        return svg;
      }

      const ICONS = {
        chevron: '<polyline points="9 18 15 12 9 6"></polyline>',
        edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>',
        trash: '<polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path>',
        restore: '<polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>',
        sun: '<circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>',
        moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>',
        check: '<polyline points="20 6 9 17 4 12"></polyline>',
        alert: '<circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line>',
        saving: '<circle cx="12" cy="12" r="9" stroke-dasharray="28 16"></circle>'
      };

      /* =====================================================================
         4. CACHÉ EN MEMORIA E ÍNDICE INCREMENTAL DE BÚSQUEDA
         ===================================================================== */
      function serializeNoteRecord(note) {
        const record = {
          id: note.id,
          title: note.title || '',
          content: note.content || '',
          tags: Array.isArray(note.tags) ? note.tags.slice() : [],
          createdAt: note.createdAt,
          updatedAt: note.updatedAt,
          deletedAt: note.deletedAt || null,
          rev: typeof note.rev === 'number' ? note.rev : 1,
          testGroup: note.testGroup || null
        };
        if (note.semilla === true) record.semilla = true;
        return record;
      }

      function sanitizePageTitle(rawTitle) {
        return String(rawTitle || '')
          .replace(/[\r\n]+/g, ' ')
          .replace(/-->/g, '')
          .trim()
          .slice(0, 80);
      }

      function parseNotePages(rawContent) {
        const normalized = String(rawContent || '').replace(/\r\n?/g, '\n');
        const hasBreak = normalized.includes('<!-- page-break');
        const hasFirstTitle = normalized.startsWith('<!-- page-title:');
        if (!hasBreak && !hasFirstTitle) {
          return [{ title: '', content: normalized }];
        }
        const lines = normalized.split('\n');
        const pages = [];
        let currentTitle = '';
        let buf = [];
        let startIdx = 0;
        if (lines.length > 0) {
          const firstTitleMatch = lines[0].match(/^<!--\s*page-title:\s*(.*?)\s*-->$/);
          if (firstTitleMatch) {
            currentTitle = sanitizePageTitle(firstTitleMatch[1]);
            startIdx = 1;
          }
        }
        let inFence = false;
        let fenceMarker = '';
        for (let i = startIdx; i < lines.length; i++) {
          const line = lines[i];
          const fenceMatch = line.match(/^(`{3,})\s*([^\s`]*)\s*$/);
          if (!inFence && fenceMatch) {
            inFence = true;
            fenceMarker = fenceMatch[1];
            buf.push(line);
            continue;
          }
          if (inFence) {
            buf.push(line);
            if (line.trim().startsWith(fenceMarker)) {
              inFence = false;
              fenceMarker = '';
            }
            continue;
          }
          const breakMatch = line.trim().match(/^<!--\s*page-break(?::\s*(.*?))?\s*-->$/);
          if (breakMatch) {
            pages.push({ title: currentTitle, content: buf.join('\n') });
            currentTitle = sanitizePageTitle(breakMatch[1] || '');
            buf = [];
            continue;
          }
          buf.push(line);
        }
        pages.push({ title: currentTitle, content: buf.join('\n') });
        return pages.length > 0 ? pages : [{ title: '', content: '' }];
      }

      function serializeNotePages(pages) {
        if (!Array.isArray(pages) || pages.length === 0) return '';
        const parts = [];
        for (let i = 0; i < pages.length; i++) {
          const item = pages[i];
          const title = sanitizePageTitle(typeof item === 'string' ? '' : (item && item.title));
          const content = String(typeof item === 'string' ? item : ((item && item.content) || ''));
          if (i === 0) {
            parts.push(title ? '<!-- page-title: ' + title + ' -->\n' + content : content);
          } else {
            const marker = title ? '<!-- page-break: ' + title + ' -->' : PAGE_BREAK_LINE;
            parts.push('\n' + marker + '\n' + content);
          }
        }
        return parts.join('');
      }

      function splitNotePages(rawContent) {
        return parseNotePages(rawContent).map(function (p) { return p.content; });
      }

      function joinNotePages(pages) {
        return serializeNotePages(pages);
      }

      function getPageDisplayName(page, index) {
        const title = page && page.title ? sanitizePageTitle(page.title) : '';
        return title || ('Hoja ' + (index + 1));
      }

      function getActivePageIndex(note) {
        if (!note) return 0;
        const pages = parseNotePages(note.content);
        const raw = state.activePageIndexByNote.has(note.id) ? state.activePageIndexByNote.get(note.id) : 0;
        const clamped = Math.max(0, Math.min(pages.length - 1, Number(raw) || 0));
        if (clamped !== raw) state.activePageIndexByNote.set(note.id, clamped);
        return clamped;
      }

      function getActivePageContent(note) {
        if (!note) return '';
        const pages = parseNotePages(note.content);
        const idx = getActivePageIndex(note);
        return pages[idx] ? pages[idx].content : '';
      }

      function setActivePageContent(note, pageText) {
        if (!note) return;
        const pages = parseNotePages(note.content);
        const idx = Math.max(0, Math.min(pages.length - 1, getActivePageIndex(note)));
        pages[idx].content = String(pageText || '').replace(/\r\n?/g, '\n');
        note.content = serializeNotePages(pages);
      }

      function setPageTitleAt(note, pageIndex, newTitle) {
        if (!note) return;
        const pages = parseNotePages(note.content);
        if (pageIndex < 0 || pageIndex >= pages.length) return;
        pages[pageIndex].title = sanitizePageTitle(newTitle);
        note.content = serializeNotePages(pages);
      }

      function findFirstMatchingPageIndex(note, rawQuery) {
        if (!note) return 0;
        const q = normalizeText(rawQuery).trim();
        if (!q) return getActivePageIndex(note);
        const pages = parseNotePages(note.content);
        for (let i = 0; i < pages.length; i++) {
          if (normalizeText((pages[i].title ? pages[i].title + '\n' : '') + pages[i].content).includes(q)) return i;
        }
        return getActivePageIndex(note);
      }

      function indexSingleNote(note) {
        const plain = parseNotePages(note.content).map(function (p) {
          return (p.title ? p.title + '\n' : '') + p.content;
        }).join('\n');
        state.searchCache.set(note.id, {
          title: normalizeText(note.title),
          content: normalizeText(plain),
          tags: note.tags.map(normalizeText)
        });
      }

      function rebuildNoteMapAndSort() {
        const useCustom = state.sidebarSortMode === 'custom' && Array.isArray(state.customNoteOrder) && state.customNoteOrder.length > 0;
        const orderIndex = useCustom ? new Map() : null;
        if (orderIndex) {
          state.customNoteOrder.forEach(function (id, idx) {
            if (typeof id === 'string' && !orderIndex.has(id)) orderIndex.set(id, idx);
          });
        }
        state.notes.sort(function (a, b) {
          if (orderIndex && !a.deletedAt && !b.deletedAt) {
            const hasA = orderIndex.has(a.id);
            const hasB = orderIndex.has(b.id);
            if (hasA && hasB) return orderIndex.get(a.id) - orderIndex.get(b.id);
            // Clases nuevas (sin posición guardada) aparecen arriba por última edición
            if (hasA !== hasB) return hasA ? 1 : -1;
          }
          const ta = Date.parse(a.updatedAt) || 0;
          const tb = Date.parse(b.updatedAt) || 0;
          return tb - ta;
        });
        state.noteMap.clear();
        state.notes.forEach(function (note) {
          state.noteMap.set(note.id, note);
        });
      }

      async function loadSidebarOrderMeta() {
        if (!state.db) return;
        const savedMode = await dbGetMeta(SIDEBAR_SORT_META_KEY);
        const savedOrder = await dbGetMeta(SIDEBAR_ORDER_META_KEY);
        if (savedMode === 'custom' && Array.isArray(savedOrder) && savedOrder.length > 0) {
          state.sidebarSortMode = 'custom';
          state.customNoteOrder = savedOrder.filter(function (id) { return typeof id === 'string'; });
        } else {
          state.sidebarSortMode = 'recent';
          state.customNoteOrder = [];
        }
      }

      async function reorderNote(draggedId, targetId, placeAfter) {
        if (!draggedId || !targetId || draggedId === targetId) return;
        const activeIds = state.notes.filter(function (n) { return !n.deletedAt; }).map(function (n) { return n.id; });
        const fromIdx = activeIds.indexOf(draggedId);
        const rawToIdx = activeIds.indexOf(targetId);
        if (fromIdx === -1 || rawToIdx === -1) return;

        activeIds.splice(fromIdx, 1);
        const toIdx = activeIds.indexOf(targetId);
        const insertAt = placeAfter ? toIdx + 1 : toIdx;
        activeIds.splice(insertAt, 0, draggedId);

        state.customNoteOrder = activeIds;
        state.sidebarSortMode = 'custom';
        rebuildNoteMapAndSort();
        runSearchAndRenderSidebar(false);

        if (state.db) {
          try {
            await dbSetMeta(SIDEBAR_ORDER_META_KEY, activeIds);
            await dbSetMeta(SIDEBAR_SORT_META_KEY, 'custom');
          } catch (_) {}
        }
        broadcastSync({ type: 'order-updated' });
      }

      async function resetSidebarSortToRecent() {
        if (state.sidebarSortMode === 'recent') return;
        state.sidebarSortMode = 'recent';
        state.customNoteOrder = [];
        rebuildNoteMapAndSort();
        runSearchAndRenderSidebar(true);

        if (state.db) {
          try {
            await dbSetMeta(SIDEBAR_SORT_META_KEY, 'recent');
            await dbSetMeta(SIDEBAR_ORDER_META_KEY, []);
          } catch (_) {}
        }
        broadcastSync({ type: 'order-updated' });
        showToast('Ordenado por última edición');
      }

      function upsertNoteInMemory(note) {
        const clean = serializeNoteRecord(note);
        const existing = state.noteMap.get(clean.id);
        if (existing) {
          Object.assign(existing, clean);
          indexSingleNote(existing);
        } else {
          state.notes.push(clean);
          state.noteMap.set(clean.id, clean);
          indexSingleNote(clean);
        }
        state.expectedRevMap.set(clean.id, clean.rev);
      }

      function removeNoteFromMemory(noteId) {
        state.noteMap.delete(noteId);
        state.searchCache.delete(noteId);
        state.expectedRevMap.delete(noteId);
        state.notes = state.notes.filter(function (n) { return n.id !== noteId; });
      }

      function getActiveNote() {
        return state.noteMap.get(state.activeNoteId) || null;
      }

      /* =====================================================================
         5. CAPA DE INDEXEDDB (Una nota por registro, transacciones atómicas)
         ===================================================================== */
      function openDatabase() {
        return new Promise(function (resolve, reject) {
          if (!window.indexedDB) {
            reject(new Error('IndexedDB no está disponible en este navegador.'));
            return;
          }
          const req = window.indexedDB.open(DB_NAME, DB_VERSION);
          req.onupgradeneeded = function (event) {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NOTES)) {
              const notesStore = db.createObjectStore(STORE_NOTES, { keyPath: 'id' });
              notesStore.createIndex('updatedAt', 'updatedAt', { unique: false });
              notesStore.createIndex('deletedAt', 'deletedAt', { unique: false });
              notesStore.createIndex('testGroup', 'testGroup', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORE_IMAGES)) {
              db.createObjectStore(STORE_IMAGES, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_META)) {
              db.createObjectStore(STORE_META, { keyPath: 'key' });
            }
          };
          req.onsuccess = function () { resolve(req.result); };
          req.onerror = function () { reject(req.error || new Error('No se pudo abrir IndexedDB.')); };
          req.onblocked = function () { reject(new Error('La base de datos está bloqueada por otra pestaña.')); };
        });
      }

      function dbGetAll(storeName) {
        return new Promise(function (resolve, reject) {
          const tx = state.db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).getAll();
          req.onsuccess = function () { resolve(req.result || []); };
          req.onerror = function () { reject(req.error); };
        });
      }

      function dbGet(storeName, key) {
        return new Promise(function (resolve, reject) {
          const tx = state.db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).get(key);
          req.onsuccess = function () { resolve(req.result || null); };
          req.onerror = function () { reject(req.error); };
        });
      }

      function dbSetMeta(key, value) {
        if (!state.db) return Promise.resolve();
        return new Promise(function (resolve, reject) {
          const tx = state.db.transaction(STORE_META, 'readwrite');
          tx.objectStore(STORE_META).put({ key: key, value: value });
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { reject(tx.error); };
        });
      }

      function dbGetMeta(key) {
        if (!state.db) return Promise.resolve(null);
        return dbGet(STORE_META, key).then(function (rec) { return rec ? rec.value : null; });
      }

      function dbPutImage(id, imgData) {
        if (!state.db) return Promise.resolve({ ok: true });
        return new Promise(function (resolve) {
          const tx = state.db.transaction(STORE_IMAGES, 'readwrite');
          tx.objectStore(STORE_IMAGES).put({
            id: id,
            dataUrl: imgData.dataUrl,
            name: imgData.name || 'imagen',
            createdAt: imgData.createdAt || new Date().toISOString()
          });
          tx.oncomplete = function () { resolve({ ok: true }); };
          tx.onerror = function () { resolve({ ok: false, error: describeDbError(tx.error) }); };
          tx.onabort = function () { resolve({ ok: false, error: describeDbError(tx.error) }); };
        });
      }

      function dbDeleteImages(ids) {
        if (!state.db || !ids || ids.length === 0) return Promise.resolve();
        return new Promise(function (resolve) {
          const tx = state.db.transaction(STORE_IMAGES, 'readwrite');
          const store = tx.objectStore(STORE_IMAGES);
          ids.forEach(function (id) { store.delete(id); });
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { resolve(); };
        });
      }

      function dbDeleteNotesBatch(ids) {
        if (!state.db || !ids || ids.length === 0) return Promise.resolve({ ok: true });
        return new Promise(function (resolve) {
          const tx = state.db.transaction(STORE_NOTES, 'readwrite');
          const store = tx.objectStore(STORE_NOTES);
          ids.forEach(function (id) { store.delete(id); });
          tx.oncomplete = function () { resolve({ ok: true }); };
          tx.onerror = function () { resolve({ ok: false, error: describeDbError(tx.error) }); };
          tx.onabort = function () { resolve({ ok: false, error: describeDbError(tx.error) }); };
        });
      }

      function dbPutNotesBatch(notesArray) {
        if (!state.db || !notesArray || notesArray.length === 0) return Promise.resolve({ ok: true });
        return new Promise(function (resolve) {
          const tx = state.db.transaction(STORE_NOTES, 'readwrite');
          const store = tx.objectStore(STORE_NOTES);
          notesArray.forEach(function (n) { store.put(serializeNoteRecord(n)); });
          tx.oncomplete = function () { resolve({ ok: true }); };
          tx.onerror = function () { resolve({ ok: false, error: describeDbError(tx.error) }); };
          tx.onabort = function () { resolve({ ok: false, error: describeDbError(tx.error) }); };
        });
      }

      /** Inserta una nota SOLO si no existe ese id (usa add, nunca put, para no sobrescribir datos). */
      function dbAddNoteIfAbsent(note) {
        if (!state.db) return Promise.resolve({ ok: false, skipped: true });
        return new Promise(function (resolve) {
          let existed = false;
          let errorText = null;
          let tx;
          try {
            tx = state.db.transaction(STORE_NOTES, 'readwrite');
          } catch (err) {
            resolve({ ok: false, error: describeDbError(err) });
            return;
          }
          const req = tx.objectStore(STORE_NOTES).add(serializeNoteRecord(note));
          req.onerror = function (event) {
            if (req.error && req.error.name === 'ConstraintError') {
              existed = true;
              if (event && typeof event.preventDefault === 'function') event.preventDefault();
            } else {
              errorText = describeDbError(req.error);
            }
          };
          tx.oncomplete = function () {
            if (errorText) resolve({ ok: false, error: errorText });
            else resolve({ ok: true, existed: existed });
          };
          tx.onerror = function () {
            if (existed) resolve({ ok: true, existed: true });
            else resolve({ ok: false, error: errorText || describeDbError(tx.error) });
          };
          tx.onabort = function () {
            if (existed) resolve({ ok: true, existed: true });
            else resolve({ ok: false, error: errorText || describeDbError(tx.error) });
          };
        });
      }

      function describeDbError(err) {
        if (err && (err.name === 'QuotaExceededError' || err.code === 22)) {
          return 'No hay espacio suficiente en el navegador.';
        }
        return (err && err.message) ? err.message : 'Error al escribir en IndexedDB.';
      }

      /**
       * Guarda UNA sola nota en IndexedDB con control de revisión (evita sobrescribir cambios de otra pestaña).
       * Si force = true, omite la comprobación de revisión (solo cuando el usuario elige "Sobrescribir").
       */
      function dbSaveSingleNote(note, force) {
        const expectedRev = state.expectedRevMap.has(note.id) ? state.expectedRevMap.get(note.id) : null;
        if (!state.db) {
          const next = serializeNoteRecord(note);
          next.rev = (expectedRev || 0) + 1;
          state.expectedRevMap.set(next.id, next.rev);
          return Promise.resolve({ ok: true, note: next });
        }

        return new Promise(function (resolve) {
          let result = null;
          let tx;
          try {
            tx = state.db.transaction(STORE_NOTES, 'readwrite');
          } catch (err) {
            resolve({ ok: false, error: describeDbError(err) });
            return;
          }

          const store = tx.objectStore(STORE_NOTES);
          const getReq = store.get(note.id);

          getReq.onerror = function () {
            result = { ok: false, error: describeDbError(getReq.error) };
          };

          getReq.onsuccess = function () {
            const existing = getReq.result || null;
            if (!force && existing && expectedRev !== null && (existing.rev || 0) !== expectedRev) {
              // Otra pestaña modificó esta nota antes que nosotros
              result = { ok: false, conflict: true, remoteNote: existing };
              return;
            }

            const record = serializeNoteRecord(note);
            record.rev = (existing ? (existing.rev || 0) : 0) + 1;
            const putReq = store.put(record);
            putReq.onsuccess = function () {
              result = { ok: true, note: record };
            };
            putReq.onerror = function () {
              result = { ok: false, error: describeDbError(putReq.error) };
            };
          };

          tx.oncomplete = function () {
            if (result && result.ok) {
              note.rev = result.note.rev;
              state.expectedRevMap.set(note.id, result.note.rev);
            }
            resolve(result || { ok: false, error: 'Operación interrumpida.' });
          };
          tx.onerror = function () {
            resolve({ ok: false, error: describeDbError(tx.error) });
          };
          tx.onabort = function () {
            resolve(result && result.conflict ? result : { ok: false, error: describeDbError(tx.error) });
          };
        });
      }

      /** Reemplaza todo el contenido de IndexedDB en una sola transacción atómica (para importar en modo Reemplazar). */
      function dbReplaceAll(notesArray, imagesObj, activeNoteId) {
        if (!state.db) return Promise.resolve({ ok: true });
        return new Promise(function (resolve) {
          let tx;
          try {
            tx = state.db.transaction([STORE_NOTES, STORE_IMAGES, STORE_META], 'readwrite');
          } catch (err) {
            resolve({ ok: false, error: describeDbError(err) });
            return;
          }

          const notesStore = tx.objectStore(STORE_NOTES);
          const imagesStore = tx.objectStore(STORE_IMAGES);
          const metaStore = tx.objectStore(STORE_META);

          notesStore.clear();
          imagesStore.clear();

          notesArray.forEach(function (n) { notesStore.put(serializeNoteRecord(n)); });
          Object.keys(imagesObj || {}).forEach(function (id) {
            const img = imagesObj[id];
            if (img && isSafeImageDataUrl(img.dataUrl)) {
              imagesStore.put({ id: id, dataUrl: img.dataUrl, name: img.name || 'imagen', createdAt: img.createdAt || new Date().toISOString() });
            }
          });
          metaStore.put({ key: 'activeNoteId', value: activeNoteId });

          tx.oncomplete = function () { resolve({ ok: true }); };
          tx.onerror = function () { resolve({ ok: false, error: describeDbError(tx.error) }); };
          tx.onabort = function () { resolve({ ok: false, error: describeDbError(tx.error) }); };
        });
      }

      /* =====================================================================
         6. MIGRACIÓN SEGURA DESDE LOCALSTORAGE Y VALIDACIÓN DE RESPALDOS
         ===================================================================== */
      function createSampleData() {
        const now = new Date().toISOString();
        const noteId = generateId('clase');
        return {
          notes: [{
            id: noteId,
            title: 'Desarrollo Web',
            tags: ['bienvenida', 'markdown'],
            content: [
              'Este es un archivo de ejemplo para una clase. Crea un archivo nuevo por cada clase con **Nueva clase** en la barra lateral.',
              '',
              '## Formato Markdown básico',
              '',
              '- **Negrita** usando `**texto**`',
              '- *Cursiva* usando `*texto*`',
              '- Listas con `-` o numeradas (`1.`, `2.`)',
              '- Enlaces como [Documentación de MDN](https://developer.mozilla.org/es/)',
              '- Código en línea como `const total = 42;`',
              '- **Imágenes**: copia una captura (`Ctrl+C`) y pégala aquí (`Ctrl+V`)',
              '',
              '## Bloque de código',
              '',
              '```javascript',
              'function saludar(nombre) {',
              '  return `Hola, ${nombre}. ¡Buen estudio!`;',
              '}',
              '',
              'console.log(saludar("estudiante"));',
              '```',
              '',
              '## Atajos útiles',
              '',
              '1. `Ctrl+E` (o `Cmd+E`): alternar entre **Editar** y **Vista previa**.',
              '2. `Ctrl+K` (o `Cmd+K`): enfocar el buscador.',
              '3. `Ctrl+B` / `Ctrl+I`: aplicar negrita o cursiva.',
              '',
              '> Todo se guarda nota por nota en IndexedDB. Usa **Exportar JSON** regularmente para conservar una copia de seguridad.'
            ].join('\n'),
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
            rev: 1,
            testGroup: null,
            semilla: true
          }],
          images: {},
          activeNoteId: noteId
        };
      }

      /** Valida por completo un JSON (compatible con v1 courses+notes, v2 flat y v3 con papelera). */
      function validateAndSanitizeData(parsed) {
        if (!parsed || typeof parsed !== 'object') {
          return { ok: false, error: 'El archivo no tiene un formato de objeto JSON válido.' };
        }
        if (!Array.isArray(parsed.notes)) {
          return { ok: false, error: 'Falta la lista de clases/notas en el archivo JSON.' };
        }

        const now = new Date().toISOString();
        const noteIds = new Set();
        const notes = [];
        const courseMap = new Map();
        const coursesWithNotes = new Set();

        if (Array.isArray(parsed.courses)) {
          for (let i = 0; i < parsed.courses.length; i++) {
            const c = parsed.courses[i];
            if (c && typeof c === 'object' && typeof c.id === 'string' && typeof c.name === 'string') {
              courseMap.set(c.id.trim(), { name: c.name.trim() || 'Clase sin nombre', createdAt: typeof c.createdAt === 'string' ? c.createdAt : now });
            }
          }
        }

        for (let i = 0; i < parsed.notes.length; i++) {
          const n = parsed.notes[i];
          if (!n || typeof n !== 'object' || typeof n.id !== 'string' || !n.id.trim()) {
            return { ok: false, error: 'Una clase del archivo tiene datos inválidos.' };
          }
          if (noteIds.has(n.id)) {
            return { ok: false, error: 'Hay clases duplicadas en el archivo.' };
          }
          noteIds.add(n.id);
          if (typeof n.courseId === 'string') coursesWithNotes.add(n.courseId.trim());

          const rawTags = Array.isArray(n.tags) ? n.tags : [];
          const cleanTags = [];
          rawTags.forEach(function (t) {
            if (typeof t === 'string') {
              const norm = normalizeTag(t);
              if (norm && !cleanTags.includes(norm)) cleanTags.push(norm);
            }
          });

          const rawTitle = typeof n.title === 'string' ? n.title : '';
          const fallbackCourse = typeof n.courseId === 'string' ? courseMap.get(n.courseId.trim()) : null;

          notes.push({
            id: n.id.trim(),
            title: rawTitle.trim() ? rawTitle : (fallbackCourse ? fallbackCourse.name : ''),
            content: typeof n.content === 'string' ? n.content : '',
            tags: cleanTags,
            createdAt: typeof n.createdAt === 'string' ? n.createdAt : now,
            updatedAt: typeof n.updatedAt === 'string' ? n.updatedAt : now,
            deletedAt: typeof n.deletedAt === 'string' ? n.deletedAt : null,
            rev: (typeof n.rev === 'number' && n.rev > 0) ? Math.floor(n.rev) : 1,
            testGroup: typeof n.testGroup === 'string' ? n.testGroup : null
          });
        }

        courseMap.forEach(function (courseInfo, courseId) {
          if (!coursesWithNotes.has(courseId)) {
            let newId = 'clase_' + courseId;
            while (noteIds.has(newId)) newId += '_1';
            noteIds.add(newId);
            notes.push({
              id: newId,
              title: courseInfo.name,
              content: '',
              tags: [],
              createdAt: courseInfo.createdAt,
              updatedAt: courseInfo.createdAt,
              deletedAt: null,
              rev: 1,
              testGroup: null
            });
          }
        });

        const images = {};
        if (parsed.images && typeof parsed.images === 'object' && !Array.isArray(parsed.images)) {
          Object.keys(parsed.images).forEach(function (imgId) {
            if (!/^[a-zA-Z0-9_-]+$/.test(imgId)) return;
            const item = parsed.images[imgId];
            if (item && typeof item === 'object' && isSafeImageDataUrl(item.dataUrl)) {
              images[imgId] = {
                dataUrl: item.dataUrl,
                name: typeof item.name === 'string' ? item.name.slice(0, 120) : 'imagen',
                createdAt: typeof item.createdAt === 'string' ? item.createdAt : now
              };
            }
          });
        }

        const firstActive = notes.find(function (n) { return !n.deletedAt; });
        const activeNoteId = (typeof parsed.activeNoteId === 'string' && noteIds.has(parsed.activeNoteId))
          ? parsed.activeNoteId
          : (firstActive ? firstActive.id : null);

        return { ok: true, data: { notes: notes, images: images, activeNoteId: activeNoteId } };
      }

      /** Migra datos desde localStorage a IndexedDB y verifica que TODO se copió antes de borrar la clave antigua. */
      async function migrateLegacyLocalStorageIfNeeded() {
        let raw = null;
        try {
          raw = localStorage.getItem(LEGACY_STORAGE_KEY);
        } catch (_) {
          return false;
        }
        if (raw === null || DB_NAME !== BASE_DB_NAME) return false;

        const alreadyMigrated = await dbGetMeta('migratedFromLocalStorage');
        if (alreadyMigrated) return false;

        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch (_) {
          showStorageAlert('Se encontraron datos antiguos en localStorage con formato inválido. No se borraron para proteger tu información.');
          return false;
        }

        const validation = validateAndSanitizeData(parsed);
        if (!validation.ok) {
          showStorageAlert('No se pudo migrar desde localStorage (' + validation.error + '). Los datos antiguos siguen intactos.');
          return false;
        }

        const data = validation.data;
        try {
          const putNotesRes = await dbPutNotesBatch(data.notes);
          if (!putNotesRes.ok) throw new Error(putNotesRes.error);

          const imgIds = Object.keys(data.images);
          for (let i = 0; i < imgIds.length; i++) {
            const imgRes = await dbPutImage(imgIds[i], data.images[imgIds[i]]);
            if (!imgRes.ok) throw new Error(imgRes.error);
          }

          if (data.activeNoteId) {
            await dbSetMeta('activeNoteId', data.activeNoteId);
          }

          // Verificación estricta: comprobar que cada nota e imagen exista realmente en IndexedDB
          const storedNotes = await dbGetAll(STORE_NOTES);
          const storedNoteIds = new Set(storedNotes.map(function (n) { return n.id; }));
          for (let i = 0; i < data.notes.length; i++) {
            if (!storedNoteIds.has(data.notes[i].id)) {
              throw new Error('La verificación de migración detectó notas faltantes.');
            }
          }

          const storedImages = await dbGetAll(STORE_IMAGES);
          const storedImgIds = new Set(storedImages.map(function (im) { return im.id; }));
          for (let i = 0; i < imgIds.length; i++) {
            if (!storedImgIds.has(imgIds[i])) {
              throw new Error('La verificación de migración detectó imágenes faltantes.');
            }
          }

          await dbSetMeta('migratedFromLocalStorage', true);
          localStorage.removeItem(LEGACY_STORAGE_KEY);
          showToast('Notas migradas con éxito a IndexedDB (' + data.notes.length + ')', 'success');
          return true;
        } catch (err) {
          // NUNCA borramos localStorage si algo falló
          showStorageAlert('La migración a IndexedDB falló (' + err.message + '). Tus datos originales en localStorage siguen intactos.');
          return false;
        }
      }

      async function loadInitialData() {
        try {
          state.db = await openDatabase();
        } catch (err) {
          state.db = null;
          showStorageAlert('No se pudo abrir IndexedDB (' + err.message + '). Trabajarás en memoria temporal; exporta tus notas en JSON.');
          const sample = createSampleData();
          sample.notes.forEach(upsertNoteInMemory);
          state.activeNoteId = sample.activeNoteId;
          rebuildNoteMapAndSort();
          return;
        }

        await migrateLegacyLocalStorageIfNeeded();

        const dbNotes = await dbGetAll(STORE_NOTES);
        const dbImages = await dbGetAll(STORE_IMAGES);

        state.notes = [];
        state.noteMap.clear();
        state.searchCache.clear();
        state.expectedRevMap.clear();
        state.images = {};

        dbImages.forEach(function (im) {
          if (im && im.id && isSafeImageDataUrl(im.dataUrl)) {
            state.images[im.id] = { dataUrl: im.dataUrl, name: im.name || 'imagen', createdAt: im.createdAt || new Date().toISOString() };
          }
        });

        const initialized = await dbGetMeta('initialized');
        if (dbNotes.length === 0 && !initialized) {
          const sample = createSampleData();
          await dbPutNotesBatch(sample.notes);
          await dbSetMeta('initialized', true);
          await dbSetMeta('activeNoteId', sample.activeNoteId);
          await dbSetMeta('lastExportAt', new Date().toISOString());
          sample.notes.forEach(upsertNoteInMemory);
          state.activeNoteId = sample.activeNoteId;
          state.lastExportAt = new Date().toISOString();
        } else {
          dbNotes.forEach(upsertNoteInMemory);
          const savedActiveId = await dbGetMeta('activeNoteId');
          const savedLastExport = await dbGetMeta('lastExportAt');
          state.lastExportAt = savedLastExport || new Date().toISOString();
          if (!savedLastExport) {
            await dbSetMeta('lastExportAt', state.lastExportAt);
          }

          if (savedActiveId && state.noteMap.has(savedActiveId) && !state.noteMap.get(savedActiveId).deletedAt) {
            state.activeNoteId = savedActiveId;
          } else {
            const firstActive = state.notes.find(function (n) { return !n.deletedAt; });
            state.activeNoteId = firstActive ? firstActive.id : null;
          }
        }

        await loadSidebarOrderMeta();
        await ensureShortcutsHelpNoteOnce(dbNotes);
        rebuildNoteMapAndSort();
        checkBackupReminder();
      }

      /* =====================================================================
         7. SINCRONIZACIÓN ENTRE PESTAÑAS (BroadcastChannel + respaldo localStorage)
         ===================================================================== */
      function broadcastSync(payload) {
        const msg = Object.assign({ tabId: TAB_ID, ts: Date.now() }, payload);
        if (syncChannel) {
          try { syncChannel.postMessage(msg); } catch (_) {}
        }
        try {
          localStorage.setItem(SYNC_PING_KEY, JSON.stringify(msg));
        } catch (_) {}
      }

      async function handleRemoteSyncMessage(msg) {
        if (!msg || msg.tabId === TAB_ID || !state.db) return;

        if (msg.type === 'note-updated' && msg.noteId) {
          const remote = await dbGet(STORE_NOTES, msg.noteId);
          if (!remote) return;

          // Carga también desde IndexedDB las imágenes referenciadas por esta nota
          const remoteImgIds = extractImageIdsFromText(remote.content);
          for (let i = 0; i < remoteImgIds.length; i++) {
            const im = await dbGet(STORE_IMAGES, remoteImgIds[i]);
            if (im && im.id && isSafeImageDataUrl(im.dataUrl)) {
              state.images[im.id] = {
                dataUrl: im.dataUrl,
                name: im.name || 'imagen',
                createdAt: im.createdAt || new Date().toISOString()
              };
            }
          }

          const isEditingThisNote = state.activeNoteId === msg.noteId && state.dirtyNoteId === msg.noteId;
          if (isEditingThisNote) {
            // Protege el texto del usuario en esta pestaña en lugar de sobrescribirlo
            state.conflictInfo = { noteId: msg.noteId, remoteNote: remote };
            if (state.saveTimer) { clearTimeout(state.saveTimer); state.saveTimer = null; }
            setSaveStatus('conflict');
            dom.conflictBanner.classList.add('visible');
            return;
          }

          upsertNoteInMemory(remote);
          rebuildNoteMapAndSort();
          runSearchAndRenderSidebar(false);
          if (state.activeNoteId === msg.noteId) {
            renderWorkspace();
          }
          updateCountsUi();
        } else if (msg.type === 'note-deleted' && msg.noteId) {
          if (state.activeNoteId === msg.noteId && state.dirtyNoteId === msg.noteId) {
            showToast('Esta clase se eliminó definitivamente en otra pestaña. Tu texto sigue en pantalla.', 'error');
            return;
          }
          removeNoteFromMemory(msg.noteId);
          if (state.activeNoteId === msg.noteId) {
            const first = state.notes.find(function (n) { return !n.deletedAt; });
            state.activeNoteId = first ? first.id : null;
          }
          runSearchAndRenderSidebar(false);
          renderWorkspace();
          updateCountsUi();
        } else if (msg.type === 'reload-all') {
          if (state.dirtyNoteId) {
            showStorageAlert('Otra pestaña reemplazó o modificó varias notas. Recarga cuando termines de guardar tu nota actual.');
            return;
          }
          const dbNotes = await dbGetAll(STORE_NOTES);
          const dbImages = await dbGetAll(STORE_IMAGES);
          state.notes = [];
          state.noteMap.clear();
          state.searchCache.clear();
          state.expectedRevMap.clear();
          state.images = {};
          dbImages.forEach(function (im) {
            if (im && im.id && isSafeImageDataUrl(im.dataUrl)) {
              state.images[im.id] = { dataUrl: im.dataUrl, name: im.name || 'imagen', createdAt: im.createdAt };
            }
          });
          dbNotes.forEach(upsertNoteInMemory);
          rebuildNoteMapAndSort();
          if (state.activeNoteId && !state.noteMap.has(state.activeNoteId)) {
            const first = state.notes.find(function (n) { return !n.deletedAt; });
            state.activeNoteId = first ? first.id : null;
          }
          runSearchAndRenderSidebar(false);
          renderWorkspace();
          updateCountsUi();
        } else if (msg.type === 'order-updated') {
          await loadSidebarOrderMeta();
          rebuildNoteMapAndSort();
          runSearchAndRenderSidebar(false);
        }
      }

      function initCrossTabSync() {
        if (typeof BroadcastChannel === 'function') {
          try {
            syncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
            syncChannel.addEventListener('message', function (ev) {
              handleRemoteSyncMessage(ev.data);
            });
          } catch (_) {
            syncChannel = null;
          }
        }
        window.addEventListener('storage', function (ev) {
          if (ev.key === SYNC_PING_KEY && ev.newValue) {
            try { handleRemoteSyncMessage(JSON.parse(ev.newValue)); } catch (_) {}
          }
        });
      }

      /* =====================================================================
         8. AUTOGUARDADO (300 ms, solo escribe la nota modificada)
         ===================================================================== */
      function setSaveStatus(status) {
        state.saveStatus = status;
        dom.saveStatus.className = 'save-status ' + status;
        dom.saveStatus.innerHTML = '';

        if (status === 'saved') {
          dom.saveStatus.appendChild(createSvg(ICONS.check, 14));
          dom.saveStatus.appendChild(makeStatusText('Guardado'));
          dom.saveStatus.title = 'Todos los cambios están guardados';
        } else if (status === 'saving') {
          dom.saveStatus.appendChild(createSvg(ICONS.saving, 13));
          dom.saveStatus.appendChild(makeStatusText('Guardando...'));
          dom.saveStatus.title = 'Guardando cambios';
        } else if (status === 'conflict') {
          dom.saveStatus.appendChild(createSvg(ICONS.alert, 14));
          dom.saveStatus.appendChild(makeStatusText('Conflicto'));
          dom.saveStatus.title = 'Esta nota cambió en otra pestaña';
        } else {
          dom.saveStatus.appendChild(createSvg(ICONS.alert, 14));
          dom.saveStatus.appendChild(makeStatusText('Error al guardar'));
          dom.saveStatus.title = 'No se pudo guardar en IndexedDB';
        }
      }

      function makeStatusText(txt) {
        const s = document.createElement('span');
        s.className = 'save-status-text';
        s.textContent = txt;
        return s;
      }

      async function saveNoteNow(note, force) {
        if (!note) return { ok: true };
        setSaveStatus('saving');
        const res = await dbSaveSingleNote(note, Boolean(force));

        if (res.ok) {
          if (state.dirtyNoteId === note.id) state.dirtyNoteId = null;
          if (state.conflictInfo && state.conflictInfo.noteId === note.id) {
            state.conflictInfo = null;
            dom.conflictBanner.classList.remove('visible');
          }
          setSaveStatus('saved');
          hideStorageAlert();
          broadcastSync({ type: 'note-updated', noteId: note.id, rev: res.note.rev });
          window.Sync.schedule();
          return { ok: true };
        }

        if (res.conflict) {
          state.conflictInfo = { noteId: note.id, remoteNote: res.remoteNote };
          setSaveStatus('conflict');
          dom.conflictBanner.classList.add('visible');
          return { ok: false, conflict: true };
        }

        setSaveStatus('error');
        showStorageAlert('No se pudo guardar "' + (note.title || 'Sin título') + '". ' + res.error + ' Tu texto sigue en pantalla; exporta una copia en JSON.');
        return { ok: false, error: res.error };
      }

      function scheduleAutosave(noteId) {
        if (state.conflictInfo && state.conflictInfo.noteId === noteId) {
          setSaveStatus('conflict');
          return;
        }
        state.dirtyNoteId = noteId;
        setSaveStatus('saving');
        if (state.saveTimer) clearTimeout(state.saveTimer);
        state.saveTimer = setTimeout(function () {
          state.saveTimer = null;
          const note = state.noteMap.get(noteId);
          if (note) saveNoteNow(note, false);
        }, DEBOUNCE_MS);
      }

      function flushPendingSave() {
        if (state.saveTimer) {
          clearTimeout(state.saveTimer);
          state.saveTimer = null;
        }
        if (state.dirtyNoteId && !(state.conflictInfo && state.conflictInfo.noteId === state.dirtyNoteId)) {
          const note = state.noteMap.get(state.dirtyNoteId);
          if (note) return saveNoteNow(note, false);
        }
        return Promise.resolve({ ok: true });
      }

      /* =====================================================================
         9. ANALIZADOR MARKDOWN, TABLA DE CONTENIDO Y RESALTADO PROPIO
         ===================================================================== */
      const CODE_KEYWORDS = {
        javascript: new Set([
          'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do',
          'else', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'let',
          'new', 'null', 'of', 'return', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'undefined',
          'var', 'void', 'while', 'yield'
        ]),
        python: new Set([
          'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except',
          'False', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'None', 'nonlocal', 'not',
          'or', 'pass', 'raise', 'return', 'True', 'try', 'while', 'with', 'yield', 'print', 'len', 'range', 'self'
        ]),
        bash: new Set([
          'if', 'then', 'else', 'elif', 'fi', 'for', 'in', 'do', 'done', 'while', 'until', 'case', 'esac', 'function',
          'return', 'local', 'export', 'unset', 'readonly', 'echo', 'printf', 'cd', 'ls', 'cp', 'mv', 'rm', 'mkdir',
          'rmdir', 'cat', 'grep', 'sed', 'awk', 'find', 'chmod', 'chown', 'curl', 'git', 'npm', 'node', 'python',
          'python3', 'sudo', 'exit', 'true', 'false', 'test', 'read', 'source', 'pwd', 'touch', 'head', 'tail'
        ]),
        css: new Set([
          'important', 'from', 'to', 'and', 'or', 'not', 'only', 'var', 'calc', 'rgb', 'rgba', 'hsl', 'hsla', 'url',
          'min', 'max', 'clamp', 'auto', 'none', 'inherit', 'initial', 'unset', 'solid', 'dashed', 'dotted', 'flex',
          'grid', 'block', 'inline', 'inline-block', 'inline-flex', 'relative', 'absolute', 'fixed', 'sticky', 'hidden', 'visible'
        ])
      };

      function normalizeCodeLanguage(rawLang) {
        const clean = String(rawLang || '').trim().toLowerCase();
        if (!clean) return { key: null, label: 'Texto' };
        if (clean === 'html' || clean === 'htm' || clean === 'xml') return { key: 'html', label: 'HTML' };
        if (clean === 'css') return { key: 'css', label: 'CSS' };
        if (clean === 'javascript' || clean === 'js' || clean === 'mjs' || clean === 'cjs') return { key: 'javascript', label: 'JavaScript' };
        if (clean === 'python' || clean === 'py') return { key: 'python', label: 'Python' };
        if (clean === 'bash' || clean === 'sh' || clean === 'shell' || clean === 'zsh') return { key: 'bash', label: 'Bash' };
        return { key: null, label: String(rawLang).trim() };
      }

      function wrapToken(cls, text) { return '<span class="' + cls + '">' + escapeHtml(text) + '</span>'; }

      function scanQuoted(code, start, quote, allowMultiline) {
        let i = start + 1;
        while (i < code.length) {
          const ch = code[i];
          if (ch === '\\') { i += 2; continue; }
          if (ch === quote) return i + 1;
          if (!allowMultiline && ch === '\n') return i;
          i++;
        }
        return code.length;
      }

      function highlightHtml(code) {
        let out = '';
        let i = 0;
        while (i < code.length) {
          if (code.startsWith('<!--', i)) {
            const end = code.indexOf('-->', i + 4);
            const stop = end === -1 ? code.length : end + 3;
            out += wrapToken('tok-com', code.slice(i, stop));
            i = stop;
            continue;
          }
          if (code[i] === '<' && code[i + 1] === '!') {
            const gt = code.indexOf('>', i + 2);
            const stop = gt === -1 ? code.length : gt + 1;
            out += wrapToken('tok-com', code.slice(i, stop));
            i = stop;
            continue;
          }
          if (code[i] === '<' && /[a-zA-Z/]/.test(code[i + 1] || '')) {
            out += escapeHtml('<'); i++;
            if (code[i] === '/') { out += '/'; i++; }
            const tagMatch = code.slice(i).match(/^[a-zA-Z][a-zA-Z0-9:-]*/);
            if (tagMatch) { out += wrapToken('tok-tag', tagMatch[0]); i += tagMatch[0].length; }
            while (i < code.length && code[i] !== '>') {
              if (/\s/.test(code[i])) { out += code[i]; i++; continue; }
              if (code[i] === '"' || code[i] === "'") {
                const stop = scanQuoted(code, i, code[i], true);
                out += wrapToken('tok-str', code.slice(i, stop));
                i = stop; continue;
              }
              if (code[i] === '/' && code[i + 1] === '>') { out += '/'; i++; break; }
              if (code[i] === '=') { out += '='; i++; continue; }
              const attrMatch = code.slice(i).match(/^[a-zA-Z_:@][a-zA-Z0-9_.:-]*/);
              if (attrMatch) { out += wrapToken('tok-attr', attrMatch[0]); i += attrMatch[0].length; continue; }
              out += escapeHtml(code[i]); i++;
            }
            if (i < code.length && code[i] === '>') { out += escapeHtml('>'); i++; }
            continue;
          }
          out += escapeHtml(code[i]); i++;
        }
        return out;
      }

      function highlightCss(code) {
        const keywords = CODE_KEYWORDS.css;
        let out = ''; let i = 0;
        while (i < code.length) {
          if (code[i] === '/' && code[i + 1] === '*') {
            const end = code.indexOf('*/', i + 2);
            const stop = end === -1 ? code.length : end + 2;
            out += wrapToken('tok-com', code.slice(i, stop)); i = stop; continue;
          }
          if (code[i] === '"' || code[i] === "'") {
            const stop = scanQuoted(code, i, code[i], false);
            out += wrapToken('tok-str', code.slice(i, stop)); i = stop; continue;
          }
          if (code[i] === '@') {
            const m = code.slice(i).match(/^@[a-zA-Z-]+/);
            if (m) { out += wrapToken('tok-kw', m[0]); i += m[0].length; continue; }
          }
          if (code[i] === '#') {
            const hexMatch = code.slice(i).match(/^#[0-9a-fA-F]{3,8}\b/);
            if (hexMatch) { out += wrapToken('tok-num', hexMatch[0]); i += hexMatch[0].length; continue; }
          }
          if (/[0-9]/.test(code[i]) && (i === 0 || !/[a-zA-Z0-9_-]/.test(code[i - 1]))) {
            const numMatch = code.slice(i).match(/^(?:\d+(?:\.\d+)?)(?:px|rem|em|vh|vw|vmin|vmax|ch|ex|pt|cm|mm|in|pc|deg|rad|turn|ms|s|fr|%)?/);
            if (numMatch) { out += wrapToken('tok-num', numMatch[0]); i += numMatch[0].length; continue; }
          }
          if (/[a-zA-Z-]/.test(code[i])) {
            const wm = code.slice(i).match(/^[a-zA-Z-][a-zA-Z0-9-]*/);
            if (wm) {
              out += keywords.has(wm[0].toLowerCase()) ? wrapToken('tok-kw', wm[0]) : escapeHtml(wm[0]);
              i += wm[0].length; continue;
            }
          }
          out += escapeHtml(code[i]); i++;
        }
        return out;
      }

      function highlightGenericLang(code, langKey) {
        const keywords = CODE_KEYWORDS[langKey];
        let out = ''; let i = 0;
        while (i < code.length) {
          const ch = code[i];
          const next = code[i + 1] || '';
          if (langKey === 'javascript') {
            if (ch === '/' && next === '/') {
              const nl = code.indexOf('\n', i + 2);
              const stop = nl === -1 ? code.length : nl;
              out += wrapToken('tok-com', code.slice(i, stop)); i = stop; continue;
            }
            if (ch === '/' && next === '*') {
              const end = code.indexOf('*/', i + 2);
              const stop = end === -1 ? code.length : end + 2;
              out += wrapToken('tok-com', code.slice(i, stop)); i = stop; continue;
            }
          } else if (langKey === 'python' && ch === '#') {
            const nl = code.indexOf('\n', i + 1);
            const stop = nl === -1 ? code.length : nl;
            out += wrapToken('tok-com', code.slice(i, stop)); i = stop; continue;
          } else if (langKey === 'bash' && ch === '#') {
            const prev = i > 0 ? code[i - 1] : '';
            if (prev === '' || /[\s;()|&]/.test(prev)) {
              const nl = code.indexOf('\n', i + 1);
              const stop = nl === -1 ? code.length : nl;
              out += wrapToken('tok-com', code.slice(i, stop)); i = stop; continue;
            }
          }
          if (langKey === 'python' && (code.startsWith('"""', i) || code.startsWith("'''", i))) {
            const delim = code.slice(i, i + 3);
            const end = code.indexOf(delim, i + 3);
            const stop = end === -1 ? code.length : end + 3;
            out += wrapToken('tok-str', code.slice(i, stop)); i = stop; continue;
          }
          if (ch === '"' || ch === "'" || (langKey === 'javascript' && ch === '`')) {
            const stop = scanQuoted(code, i, ch, langKey === 'javascript' && ch === '`');
            out += wrapToken('tok-str', code.slice(i, stop)); i = stop; continue;
          }
          if (/[0-9]/.test(ch) && (i === 0 || !/[a-zA-Z0-9_$]/.test(code[i - 1]))) {
            const numMatch = code.slice(i).match(/^(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?)/);
            if (numMatch) { out += wrapToken('tok-num', numMatch[0]); i += numMatch[0].length; continue; }
          }
          if (/[a-zA-Z_$]/.test(ch)) {
            const wm = code.slice(i).match(/^[a-zA-Z_$][a-zA-Z0-9_$-]*/);
            if (wm) {
              const word = langKey === 'bash' ? wm[0] : wm[0].match(/^[a-zA-Z_$][a-zA-Z0-9_$]*/)[0];
              out += keywords.has(word) ? wrapToken('tok-kw', word) : escapeHtml(word);
              i += word.length; continue;
            }
          }
          out += escapeHtml(ch); i++;
        }
        return out;
      }

      function highlightCode(rawCode, langKey) {
        if (!langKey) return escapeHtml(rawCode);
        if (langKey === 'html') return highlightHtml(rawCode);
        if (langKey === 'css') return highlightCss(rawCode);
        return highlightGenericLang(rawCode, langKey);
      }

      function copyTextToClipboard(text) {
        function fallbackCopy() {
          return new Promise(function (resolve, reject) {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.top = '-9999px';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            ta.setSelectionRange(0, ta.value.length);
            let ok = false;
            try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
            document.body.removeChild(ta);
            if (ok) resolve(); else reject(new Error('copy_failed'));
          });
        }
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          return navigator.clipboard.writeText(text).catch(fallbackCopy);
        }
        return fallbackCopy();
      }

      function parseInlineMarkdown(rawText) {
        const cleanInput = String(rawText).replace(/[\u0001\u0002]/g, '');
        const inlineTokens = [];
        const imageTokens = [];
        const linkTokens = [];

        const withPlaceholders = cleanInput.replace(/`([^`\n]+)`/g, function (_, code) {
          const idx = inlineTokens.length;
          inlineTokens.push('<code>' + escapeHtml(code) + '</code>');
          return '\u0001C' + idx + '\u0002';
        });

        let html = escapeHtml(withPlaceholders);

        html = html.replace(/!\[([^\]]*)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g, function (_, alt, escapedSrc) {
          const decodedSrc = escapedSrc.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
          const altText = alt.trim();
          const idx = imageTokens.length;

          const localMatch = decodedSrc.match(/^img:\/\/([a-zA-Z0-9_-]+)$/);
          if (localMatch) {
            const imgObj = state.images[localMatch[1]];
            if (imgObj && isSafeImageDataUrl(imgObj.dataUrl)) {
              const caption = altText && altText.toLowerCase() !== 'imagen' ? '<span class="md-image-caption">' + altText + '</span>' : '';
              imageTokens.push('<span class="md-image-figure"><img src="' + imgObj.dataUrl + '" alt="' + (altText || 'Imagen') + '" data-lightbox="true" loading="lazy" />' + caption + '</span>');
            } else {
              imageTokens.push('<span class="md-image-missing">Imagen no disponible' + (altText ? ': ' + altText : '') + '</span>');
            }
            return '\u0001I' + idx + '\u0002';
          }

          const safeUrl = sanitizeUrl(decodedSrc);
          if (safeUrl && /^https?:\/\//i.test(safeUrl)) {
            const caption = altText ? '<span class="md-image-caption">' + altText + '</span>' : '';
            imageTokens.push('<span class="md-image-figure"><img src="' + escapeHtml(safeUrl) + '" alt="' + (altText || 'Imagen') + '" data-lightbox="true" loading="lazy" referrerpolicy="no-referrer" />' + caption + '</span>');
            return '\u0001I' + idx + '\u0002';
          }
          return altText || '';
        });

        html = html.replace(/\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g, function (_, label, escapedUrl) {
          const decodedUrl = escapedUrl.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
          const safeUrl = sanitizeUrl(decodedUrl);
          if (!safeUrl) return label;
          const attrs = safeUrl.startsWith('#') ? '' : ' target="_blank" rel="noopener noreferrer"';
          const idx = linkTokens.length;
          linkTokens.push('<a href="' + escapeHtml(safeUrl) + '"' + attrs + '>' + label + '</a>');
          return '\u0001L' + idx + '\u0002';
        });

        html = html.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
        html = html.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
        html = html.replace(/(^|[\s(])___([^_]+)___(?=$|[\s).,!?;:])/g, '$1<strong><em>$2</em></strong>');
        html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
        html = html.replace(/(^|[\s(])__([^_\n]+)__(?=$|[\s).,!?;:])/g, '$1<strong>$2</strong>');
        html = html.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
        html = html.replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,!?;:])/g, '$1<em>$2</em>');
        html = html.replace(/==(amarillo|verde|rosa|azul|naranja|morado|yellow|green|pink|blue|orange|purple):((?:(?!==)[\s\S])+?)==/gi, function (_, rawColor, inner) {
          const map = { amarillo: 'amarillo', yellow: 'amarillo', verde: 'verde', green: 'verde', rosa: 'rosa', pink: 'rosa', azul: 'azul', blue: 'azul', naranja: 'naranja', orange: 'naranja', morado: 'morado', purple: 'morado' };
          const key = map[String(rawColor).toLowerCase()] || 'amarillo';
          return '<mark class="hl hl-' + key + '">' + inner + '</mark>';
        });
        html = html.replace(/==(?![\s=])((?:(?!==)[\s\S])+?)(?<![\s=])==/g, '<mark class="hl hl-amarillo">$1</mark>');

        html = html.replace(/\u0001L(\d+)\u0002/g, function (_, idx) { return linkTokens[Number(idx)] || ''; });
        html = html.replace(/\u0001I(\d+)\u0002/g, function (_, idx) { return imageTokens[Number(idx)] || ''; });
        html = html.replace(/\u0001C(\d+)\u0002/g, function (_, idx) { return inlineTokens[Number(idx)] || ''; });
        return html;
      }

      function renderListItemContent(item) {
        if (item.type === 'ul') {
          const taskMatch = String(item.text || '').match(/^\[( |x|X)\]\s+(.*)$/);
          if (taskMatch) {
            const checked = taskMatch[1].toLowerCase() === 'x';
            return {
              attrs: ' class="task-list-item' + (checked ? ' checked' : '') + '"',
              html: '<input type="checkbox" class="task-checkbox" disabled' + (checked ? ' checked' : '') + ' aria-label="' + (checked ? 'Tarea completada' : 'Tarea pendiente') + '" /><span class="task-text">' + parseInlineMarkdown(taskMatch[2]) + '</span>'
            };
          }
        }
        return { attrs: '', html: parseInlineMarkdown(item.text) };
      }

      function renderListBlock(items) {
        let html = '';
        const stack = [];
        function closeTop() { const top = stack.pop(); if (top) html += '</li></' + top.type + '>'; }
        items.forEach(function (item) {
          const rendered = renderListItemContent(item);
          if (stack.length === 0) {
            stack.push({ type: item.type, indent: item.indent });
            html += '<' + item.type + '><li' + rendered.attrs + '>' + rendered.html;
            return;
          }
          let current = stack[stack.length - 1];
          if (item.indent > current.indent) {
            stack.push({ type: item.type, indent: item.indent });
            html += '<' + item.type + '><li' + rendered.attrs + '>' + rendered.html;
          } else {
            while (stack.length > 0 && item.indent < stack[stack.length - 1].indent) closeTop();
            current = stack[stack.length - 1];
            if (!current || current.type !== item.type) {
              if (current) closeTop();
              stack.push({ type: item.type, indent: item.indent });
              html += '<' + item.type + '><li' + rendered.attrs + '>' + rendered.html;
            } else {
              html += '</li><li' + rendered.attrs + '>' + rendered.html;
            }
          }
        });
        while (stack.length > 0) closeTop();
        return html;
      }

      function hasUnescapedPipe(line) {
        const str = String(line || '');
        for (let i = 0; i < str.length; i++) {
          if (str[i] === '\\') { i++; continue; }
          if (str[i] === '|') return true;
        }
        return false;
      }

      function splitTableRow(line) {
        let str = String(line || '').trim();
        if (str.startsWith('|')) str = str.slice(1);
        if (str.endsWith('|')) {
          let backslashes = 0;
          for (let j = str.length - 2; j >= 0 && str[j] === '\\'; j--) backslashes++;
          if (backslashes % 2 === 0) str = str.slice(0, -1);
        }
        const cells = [];
        let current = '';
        for (let i = 0; i < str.length; i++) {
          const ch = str[i];
          if (ch === '\\' && i + 1 < str.length && str[i + 1] === '|') {
            current += '|';
            i++;
          } else if (ch === '|') {
            cells.push(current.trim());
            current = '';
          } else {
            current += ch;
          }
        }
        cells.push(current.trim());
        return cells;
      }

      function isTableSeparatorLine(line) {
        const trimmed = String(line || '').trim();
        if (!trimmed || !hasUnescapedPipe(trimmed)) return false;
        return /^\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)+\|?$/.test(trimmed) ||
          /^\|\s*:?-{3,}:?\s*\|$/.test(trimmed);
      }

      function isTableStart(lines, index) {
        if (index + 1 >= lines.length) return false;
        const headerLine = lines[index];
        const sepLine = lines[index + 1];
        if (!hasUnescapedPipe(headerLine) || !isTableSeparatorLine(sepLine)) return false;
        const headers = splitTableRow(headerLine);
        const seps = splitTableRow(sepLine);
        return headers.length > 0 && headers.length === seps.length;
      }

      function parseTableAlignments(sepCells) {
        return sepCells.map(function (cell) {
          const c = cell.trim();
          const left = c.startsWith(':');
          const right = c.endsWith(':');
          if (left && right) return 'align-center';
          if (right) return 'align-right';
          return '';
        });
      }

      function renderTableBlock(headerCells, alignments, bodyRows) {
        const colCount = headerCells.length;
        const headHtml = '<thead><tr>' + headerCells.map(function (cell, idx) {
          const cls = alignments[idx] ? ' class="' + alignments[idx] + '"' : '';
          return '<th' + cls + '>' + parseInlineMarkdown(cell) + '</th>';
        }).join('') + '</tr></thead>';

        let bodyHtml = '';
        if (bodyRows.length > 0) {
          bodyHtml = '<tbody>' + bodyRows.map(function (row) {
            let cellsHtml = '';
            for (let c = 0; c < colCount; c++) {
              const cls = alignments[c] ? ' class="' + alignments[c] + '"' : '';
              cellsHtml += '<td' + cls + '>' + parseInlineMarkdown(c < row.length ? row[c] : '') + '</td>';
            }
            return '<tr>' + cellsHtml + '</tr>';
          }).join('') + '</tbody>';
        }
        return '<div class="table-wrap"><table>' + headHtml + bodyHtml + '</table></div>';
      }

      function stripInlineMarkdownForToc(rawText) {
        return String(rawText || '')
          .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
          .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
          .replace(/`([^`]+)`/g, '$1')
          .replace(/==(amarillo|verde|rosa|azul|naranja|morado|yellow|green|pink|blue|orange|purple):([^=\n]+)==/gi, '$2')
          .replace(/==([^=\n]+)==/g, '$1')
          .replace(/~~([^~]+)~~/g, '$1')
          .replace(/\*\*\*([^*]+)\*\*\*/g, '$1')
          .replace(/\*\*([^*]+)\*\*/g, '$1')
          .replace(/\*([^*]+)\*/g, '$1')
          .replace(/___([^_]+)___/g, '$1')
          .replace(/__([^_]+)__/g, '$1')
          .replace(/(^|[\s(])_([^_]+)_(?=$|[\s).,!?;:])/g, '$1$2')
          .trim();
      }

      function createUniqueHeadingId(plainText, usedIds) {
        const baseSlug = normalizeText(plainText).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'seccion';
        const baseId = 'sec-' + baseSlug;
        const count = usedIds.get(baseId) || 0;
        usedIds.set(baseId, count + 1);
        return count === 0 ? baseId : baseId + '-' + (count + 1);
      }

      function expandMultilineHighlightsOutsideCode(markdownText) {
        const raw = String(markdownText || '').replace(/\r\n?/g, '\n');
        const lines = raw.split('\n');
        const chunks = [];
        let buf = [];
        let inFence = false;
        let fenceMarker = '';

        function flushTextChunk() {
          if (buf.length === 0) return;
          let chunk = buf.join('\n');
          buf = [];
          function wrapMultiline(rawColor, inner) {
            if (!inner.includes('\n')) return null;
            const prefix = rawColor ? '==' + rawColor + ':' : '==';
            return inner.split('\n').map(function (ln) {
              if (!ln.trim()) return ln;
              const m = ln.match(/^(\s*)(#{1,6}\s+|>\s?|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)?(.*)$/);
              if (m && m[3].trim()) {
                return m[1] + (m[2] || '') + prefix + m[3] + '==';
              }
              return ln;
            }).join('\n');
          }
          const hlTokens = [];
          chunk = chunk.replace(/==(amarillo|verde|rosa|azul|naranja|morado|yellow|green|pink|blue|orange|purple):((?:(?!==)[\s\S])+?)==/gi, function (full, rawColor, inner) {
            const expanded = wrapMultiline(rawColor, inner);
            const idx = hlTokens.length;
            hlTokens.push(expanded !== null ? expanded : full);
            return '\u0001H' + idx + '\u0002';
          });
          chunk = chunk.replace(/==(?![\s=])((?:(?!==)[\s\S])+?)(?<![\s=])==/g, function (full, inner) {
            const expanded = wrapMultiline('', inner);
            const idx = hlTokens.length;
            hlTokens.push(expanded !== null ? expanded : full);
            return '\u0001H' + idx + '\u0002';
          });
          chunk = chunk.replace(/\u0001H(\d+)\u0002/g, function (_, idx) { return hlTokens[Number(idx)] || ''; });
          chunks.push(chunk);
        }

        for (let idx = 0; idx < lines.length; idx++) {
          const ln = lines[idx];
          const fenceMatch = ln.match(/^(`{3,})\s*([^\s`]*)\s*$/);
          if (!inFence && fenceMatch) {
            flushTextChunk();
            inFence = true;
            fenceMarker = fenceMatch[1];
            chunks.push(ln);
            continue;
          }
          if (inFence) {
            chunks.push(ln);
            if (ln.trim().startsWith(fenceMarker)) {
              inFence = false;
              fenceMarker = '';
            }
            continue;
          }
          buf.push(ln);
        }
        flushTextChunk();
        return chunks.join('\n');
      }

      function attachSrcLineAttrs(blockHtml, startLine, endLine) {
        if (!blockHtml) return blockHtml;
        const s = Math.max(0, Number(startLine) || 0);
        const e = Math.max(s, Number(endLine) || s);
        return blockHtml.replace(/^<([a-zA-Z0-9]+)(\s|>|\/)/, '<$1 data-src-start="' + s + '" data-src-end="' + e + '"$2');
      }

      function renderMarkdownWithToc(markdownText, tocContext) {
        const context = tocContext === undefined ? { headings: [], usedIds: new Map(), collect: true } : tocContext;
        const trackLines = Boolean(context && context.collect);
        const prepared = expandMultilineHighlightsOutsideCode(markdownText);
        const lines = prepared.split('\n');
        const output = [];
        let i = 0;

        function pushBlock(blockHtml, startLine, endLine) {
          output.push(trackLines ? attachSrcLineAttrs(blockHtml, startLine, endLine) : blockHtml);
        }

        while (i < lines.length) {
          const line = lines[i];
          const fenceMatch = line.match(/^(`{3,})\s*([^\s`]*)\s*$/);
          if (fenceMatch) {
            const blockStart = i;
            const fence = fenceMatch[1];
            const rawLang = fenceMatch[2] || '';
            const codeLines = [];
            i++;
            while (i < lines.length && !lines[i].trim().startsWith(fence)) { codeLines.push(lines[i]); i++; }
            const blockEnd = Math.min(lines.length - 1, i);
            i++;
            const langInfo = normalizeCodeLanguage(rawLang);
            const highlighted = highlightCode(codeLines.join('\n'), langInfo.key);
            const header =
              '<div class="code-block-header">' +
              '<span class="code-lang-label">' + escapeHtml(langInfo.label) + '</span>' +
              '<button type="button" class="code-copy-btn" data-copy-code="true" aria-label="Copiar código">Copiar</button>' +
              '</div>';
            pushBlock('<div class="code-block">' + header + '<pre><code>' + highlighted + '</code></pre></div>', blockStart, blockEnd);
            continue;
          }
          if (line.trim() === '') { i++; continue; }

          const headingMatch = line.match(/^[ \t]*(#{1,6})\s+(.*)$/);
          if (headingMatch) {
            const level = headingMatch[1].length;
            const rawHeading = headingMatch[2].trim();
            let idAttr = '';
            if (context && context.collect && level >= 1 && level <= 3) {
              const plainText = stripInlineMarkdownForToc(rawHeading) || 'Sección';
              const headingId = createUniqueHeadingId(plainText, context.usedIds);
              context.headings.push({ level: level, text: plainText, id: headingId });
              idAttr = ' id="' + escapeHtml(headingId) + '"';
            }
            pushBlock('<h' + level + idAttr + '>' + parseInlineMarkdown(rawHeading) + '</h' + level + '>', i, i);
            i++; continue;
          }
          if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) { pushBlock('<hr />', i, i); i++; continue; }
          if (/^>\s?/.test(line)) {
            const blockStart = i;
            const qLines = [];
            while (i < lines.length && /^>\s?/.test(lines[i])) { qLines.push(lines[i].replace(/^>\s?/, '')); i++; }
            pushBlock('<blockquote>' + renderMarkdownWithToc(qLines.join('\n'), null).html + '</blockquote>', blockStart, i - 1);
            continue;
          }
          if (isTableStart(lines, i)) {
            const blockStart = i;
            const headerCells = splitTableRow(lines[i]);
            const alignments = parseTableAlignments(splitTableRow(lines[i + 1]));
            i += 2;
            const bodyRows = [];
            while (
              i < lines.length && lines[i].trim() !== '' &&
              !/^(`{3,})/.test(lines[i]) && hasUnescapedPipe(lines[i])
            ) {
              bodyRows.push(splitTableRow(lines[i]));
              i++;
            }
            pushBlock(renderTableBlock(headerCells, alignments, bodyRows), blockStart, i - 1);
            continue;
          }
          const listMatch = line.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
          if (listMatch) {
            const blockStart = i;
            const items = [];
            while (i < lines.length) {
              const m = lines[i].match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
              if (!m) break;
              items.push({ indent: m[1].replace(/\t/g, '  ').length, type: /\d+\./.test(m[2]) ? 'ol' : 'ul', text: m[3] });
              i++;
            }
            pushBlock(renderListBlock(items), blockStart, i - 1);
            continue;
          }
          const blockStart = i;
          const pLines = [];
          while (
            i < lines.length && lines[i].trim() !== '' &&
            !/^(`{3,})/.test(lines[i]) && !/^[ \t]*(#{1,6})\s+/.test(lines[i]) &&
            !/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(lines[i]) &&
            !/^>\s?/.test(lines[i]) && !/^(\s*)([-*+]|\d+\.)\s+/.test(lines[i]) &&
            !isTableStart(lines, i)
          ) {
            pLines.push(parseInlineMarkdown(lines[i]));
            i++;
          }
          if (pLines.length > 0) pushBlock('<p>' + pLines.join('<br />') + '</p>', blockStart, i - 1);
        }
        return { html: output.join('\n'), headings: context ? context.headings : [] };
      }

      /* =====================================================================
         10. TEMA, AVISOS, MODALES Y RECORDATORIO DE 7 DÍAS
         ===================================================================== */
      function applyTheme(theme) {
        const valid = theme === 'light' ? 'light' : 'dark';
        state.theme = valid;
        document.documentElement.setAttribute('data-theme', valid);
        dom.themeToggleBtn.innerHTML = '';
        dom.themeToggleBtn.appendChild(createSvg(valid === 'dark' ? ICONS.sun : ICONS.moon, 16));
        const label = valid === 'dark' ? 'Cambiar a modo claro (Alt+L)' : 'Cambiar a modo oscuro (Alt+L)';
        dom.themeToggleBtn.title = label;
        dom.themeToggleBtn.setAttribute('aria-label', label);
        const themeMeta = document.querySelector('meta[name="theme-color"]');
        if (themeMeta) themeMeta.setAttribute('content', valid === 'dark' ? '#1d201f' : '#ededf4');
      }

      function loadTheme() {
        try { applyTheme(localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'); }
        catch (_) { applyTheme('dark'); }
      }

      function toggleTheme() {
        const next = state.theme === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
      }

      function showStorageAlert(msg) {
        dom.storageAlertText.textContent = msg;
        dom.storageAlertBanner.classList.add('visible');
      }
      function hideStorageAlert() { dom.storageAlertBanner.classList.remove('visible'); }

      function checkBackupReminder() {
        const activeCount = state.notes.filter(function (n) { return !n.deletedAt; }).length;
        if (state.reminderSnoozed || activeCount === 0 || !state.lastExportAt) {
          dom.backupReminderBanner.classList.remove('visible');
          return;
        }
        const elapsed = Date.now() - (Date.parse(state.lastExportAt) || 0);
        if (elapsed >= BACKUP_REMINDER_MS) {
          const days = Math.floor(elapsed / (24 * 60 * 60 * 1000));
          dom.backupReminderText.textContent = 'Han pasado ' + days + ' días desde tu última copia de seguridad en JSON.';
          dom.backupReminderBanner.classList.add('visible');
        } else {
          dom.backupReminderBanner.classList.remove('visible');
        }
      }

      function showToast(message, type) {
        const toast = document.createElement('div');
        toast.className = 'toast' + (type ? ' ' + type : '');
        toast.textContent = message;
        dom.toastContainer.appendChild(toast);
        requestAnimationFrame(function () { toast.classList.add('visible'); });
        setTimeout(function () {
          toast.classList.remove('visible');
          setTimeout(function () { if (toast.parentNode) toast.parentNode.removeChild(toast); }, 220);
        }, type === 'error' ? 5200 : 2800);
      }

      /** Abre un modal flexible (confirmación, input de texto o botones múltiples como Combinar/Reemplazar). */
      function openModal(config) {
        return new Promise(function (resolve) {
          modalResolve = resolve;
          dom.modalTitle.textContent = config.title || 'Confirmar';
          dom.modalMessage.textContent = config.message || '';
          dom.modalMessage.classList.toggle('hidden', !config.message);

          const hasInput = Boolean(config.input);
          dom.modalInput.classList.toggle('hidden', !hasInput);
          if (hasInput) {
            dom.modalInput.placeholder = config.placeholder || '';
            dom.modalInput.value = config.initialValue || '';
          }

          dom.modalActions.innerHTML = '';
          const buttons = config.buttons || [
            { label: 'Cancelar', value: hasInput ? null : false, className: 'btn btn-secondary' },
            { label: config.confirmText || 'Confirmar', value: hasInput ? '__SUBMIT__' : true, className: 'btn ' + (config.danger ? 'btn-danger' : 'btn-primary'), submit: true }
          ];

          let focusTarget = null;
          buttons.forEach(function (cfg) {
            const btn = document.createElement('button');
            btn.type = cfg.submit ? 'submit' : 'button';
            btn.className = cfg.className || 'btn btn-secondary';
            btn.textContent = cfg.label;
            if (!cfg.submit) {
              btn.addEventListener('click', function () { closeModal(cfg.value); });
            } else {
              btn.dataset.submitValue = String(cfg.value);
              focusTarget = btn;
            }
            dom.modalActions.appendChild(btn);
          });

          dom.modalOverlay.classList.add('open');
          if (hasInput) { dom.modalInput.focus(); dom.modalInput.select(); }
          else if (focusTarget) { focusTarget.focus(); }
        });
      }

      function closeModal(result) {
        dom.modalOverlay.classList.remove('open');
        const cb = modalResolve;
        modalResolve = null;
        if (cb) cb(result);
      }

      function openConfirmModal(opts) {
        return openModal({ title: opts.title, message: opts.message, confirmText: opts.confirmText, danger: opts.danger });
      }

      function openPromptModal(opts) {
        return openModal({ title: opts.title, message: opts.message, input: true, placeholder: opts.placeholder, initialValue: opts.initialValue, confirmText: opts.confirmText });
      }

      /* =====================================================================
         11. BÚSQUEDA ASÍNCRONA POR BLOQUES Y RENDERIZADO PAGINADO (50 en 50)
         ===================================================================== */
      function getSearchSnippet(content, normalizedQuery) {
        const plain = parseNotePages(content).map(function (p) {
          return (p.title ? p.title + ' — ' : '') + p.content;
        }).join(' ').replace(/\s+/g, ' ').trim();
        if (!plain || !normalizedQuery) return '';
        const idx = normalizeText(plain).indexOf(normalizedQuery);
        if (idx === -1) return '';
        const start = Math.max(0, idx - 18);
        const end = Math.min(plain.length, idx + normalizedQuery.length + 34);
        return (start > 0 ? '…' : '') + plain.slice(start, end) + (end < plain.length ? '…' : '');
      }

      /** Ejecuta el filtrado/búsqueda en bloques para no congelar la pantalla con miles de notas. */
      function runSearchAndRenderSidebar(resetPagination) {
        if (resetPagination) {
          state.visibleCount = SIDEBAR_PAGE_SIZE;
          dom.sidebarScroll.scrollTop = 0;
        }

        const token = ++state.searchToken;
        const normalizedQuery = normalizeText(state.searchQuery.trim());
        const showTrash = state.view === 'trash';
        const pool = state.notes.filter(function (n) { return showTrash ? Boolean(n.deletedAt) : !n.deletedAt; });

        // Si no hay texto de búsqueda, el filtro es instantáneo
        if (!normalizedQuery) {
          dom.searchProgress.classList.add('hidden');
          state.filteredNotes = state.activeTag && !showTrash
            ? pool.filter(function (n) { return n.tags.includes(state.activeTag); })
            : pool;
          renderNoteListChunked();
          renderTagsSidebar();
          updateCountsUi();
          return;
        }

        const results = [];
        let cursor = 0;

        function processChunk() {
          if (token !== state.searchToken) return;
          const end = Math.min(pool.length, cursor + SEARCH_CHUNK_SIZE);

          for (let i = cursor; i < end; i++) {
            const note = pool[i];
            if (!showTrash && state.activeTag && !note.tags.includes(state.activeTag)) continue;
            let cached = state.searchCache.get(note.id);
            if (!cached) { indexSingleNote(note); cached = state.searchCache.get(note.id); }
            if (
              cached.title.includes(normalizedQuery) ||
              cached.content.includes(normalizedQuery) ||
              cached.tags.some(function (t) { return t.includes(normalizedQuery); })
            ) {
              results.push(note);
            }
          }

          cursor = end;
          if (cursor < pool.length) {
            dom.searchProgress.textContent = 'Buscando: ' + cursor + ' / ' + pool.length + '...';
            dom.searchProgress.classList.remove('hidden');
            setTimeout(processChunk, 0);
          } else {
            dom.searchProgress.classList.add('hidden');
            state.filteredNotes = results;
            renderNoteListChunked();
            updateCountsUi();
          }
        }

        processChunk();
      }

      function scheduleSearch() {
        dom.searchClearBtn.classList.toggle('visible', state.searchQuery.length > 0);
        if (state.searchTimer) clearTimeout(state.searchTimer);
        state.searchTimer = setTimeout(function () {
          state.searchTimer = null;
          runSearchAndRenderSidebar(true);
        }, DEBOUNCE_MS);
      }

      function clearDragDropClasses() {
        dom.noteList.querySelectorAll('.note-row.dragging, .note-row.drop-before, .note-row.drop-after').forEach(function (el) {
          el.classList.remove('dragging', 'drop-before', 'drop-after');
        });
      }

      function createDragGripSvg() {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('width', '12');
        svg.setAttribute('height', '14');
        svg.setAttribute('viewBox', '0 0 12 14');
        svg.setAttribute('fill', 'currentColor');
        svg.setAttribute('aria-hidden', 'true');
        [[4, 3], [8, 3], [4, 7], [8, 7], [4, 11], [8, 11]].forEach(function (pt) {
          const c = document.createElementNS(ns, 'circle');
          c.setAttribute('cx', String(pt[0]));
          c.setAttribute('cy', String(pt[1]));
          c.setAttribute('r', '1.2');
          svg.appendChild(c);
        });
        return svg;
      }

      function bindRowDragEvents(row, handle, noteId) {
        row.draggable = true;
        row.addEventListener('dragstart', function (e) {
          if (e.target && e.target.closest && e.target.closest('.row-actions')) {
            e.preventDefault();
            return;
          }
          draggedNoteId = noteId;
          row.classList.add('dragging');
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            try { e.dataTransfer.setData('text/plain', noteId); } catch (_) {}
          }
        });
        row.addEventListener('dragover', function (e) {
          if (!draggedNoteId || draggedNoteId === noteId) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
          const rect = row.getBoundingClientRect();
          const placeAfter = e.clientY > rect.top + rect.height / 2;
          row.classList.toggle('drop-before', !placeAfter);
          row.classList.toggle('drop-after', placeAfter);
        });
        row.addEventListener('dragleave', function (e) {
          if (!row.contains(e.relatedTarget)) {
            row.classList.remove('drop-before', 'drop-after');
          }
        });
        row.addEventListener('drop', function (e) {
          if (!draggedNoteId || draggedNoteId === noteId) return;
          e.preventDefault();
          const rect = row.getBoundingClientRect();
          const placeAfter = e.clientY > rect.top + rect.height / 2;
          const srcId = draggedNoteId;
          draggedNoteId = null;
          clearDragDropClasses();
          reorderNote(srcId, noteId, placeAfter);
        });
        row.addEventListener('dragend', function () {
          draggedNoteId = null;
          clearDragDropClasses();
        });

        // Soporte táctil desde el asa para celular/tablet
        let touchTargetId = null;
        let touchPlaceAfter = false;
        handle.addEventListener('touchstart', function (e) {
          if (!e.touches || e.touches.length !== 1) return;
          draggedNoteId = noteId;
          touchTargetId = null;
          row.classList.add('dragging');
        }, { passive: true });
        handle.addEventListener('touchmove', function (e) {
          if (!draggedNoteId || !e.touches || e.touches.length !== 1) return;
          e.preventDefault();
          const t = e.touches[0];
          const el = document.elementFromPoint(t.clientX, t.clientY);
          const targetRow = el && el.closest ? el.closest('.note-row') : null;
          dom.noteList.querySelectorAll('.note-row.drop-before, .note-row.drop-after').forEach(function (r) {
            r.classList.remove('drop-before', 'drop-after');
          });
          if (!targetRow || !dom.noteList.contains(targetRow) || targetRow.dataset.noteId === draggedNoteId) {
            touchTargetId = null;
            return;
          }
          const rect = targetRow.getBoundingClientRect();
          touchPlaceAfter = t.clientY > rect.top + rect.height / 2;
          touchTargetId = targetRow.dataset.noteId;
          targetRow.classList.toggle('drop-before', !touchPlaceAfter);
          targetRow.classList.toggle('drop-after', touchPlaceAfter);
        }, { passive: false });
        handle.addEventListener('touchend', function () {
          const srcId = draggedNoteId;
          const dstId = touchTargetId;
          const after = touchPlaceAfter;
          draggedNoteId = null;
          touchTargetId = null;
          clearDragDropClasses();
          if (srcId && dstId && srcId !== dstId) {
            reorderNote(srcId, dstId, after);
          }
        });
        handle.addEventListener('touchcancel', function () {
          draggedNoteId = null;
          touchTargetId = null;
          clearDragDropClasses();
        });
      }

      function buildNoteRowElement(note, showTrash, normalizedQuery) {
        const row = document.createElement('div');
        row.className = 'note-row' + (note.id === state.activeNoteId ? ' active' : '');
        row.dataset.noteId = note.id;

        const canReorder = !showTrash && !normalizedQuery;
        if (canReorder) {
          const handle = document.createElement('span');
          handle.className = 'note-drag-handle';
          handle.title = 'Arrastrar para reordenar';
          handle.setAttribute('aria-hidden', 'true');
          handle.appendChild(createDragGripSvg());
          row.appendChild(handle);
          bindRowDragEvents(row, handle, note.id);
        }

        const selectBtn = document.createElement('button');
        selectBtn.type = 'button';
        selectBtn.className = 'note-select-btn';
        selectBtn.addEventListener('click', function () { selectNote(note.id); });

        const titleSpan = document.createElement('span');
        titleSpan.className = 'note-title-text';
        titleSpan.textContent = note.title || 'Sin título';
        titleSpan.title = note.title || 'Sin título';
        selectBtn.appendChild(titleSpan);

        if (normalizedQuery) {
          const cached = state.searchCache.get(note.id);
          if (!cached || !cached.title.includes(normalizedQuery)) {
            const snippet = getSearchSnippet(note.content, normalizedQuery);
            if (snippet) {
              const sSpan = document.createElement('span');
              sSpan.className = 'note-snippet';
              sSpan.textContent = snippet;
              selectBtn.appendChild(sSpan);
            }
          }
        }

        const actions = document.createElement('div');
        actions.className = 'row-actions';
        if (showTrash) {
          actions.appendChild(createIconActionBtn(ICONS.restore, 'Restaurar clase', false, function () { restoreNote(note.id); }));
          actions.appendChild(createIconActionBtn(ICONS.trash, 'Eliminar definitivamente', true, function () { permanentlyDeleteNote(note.id); }));
        } else {
          actions.appendChild(createIconActionBtn(ICONS.edit, 'Renombrar clase', false, function () { renameNote(note.id); }));
          actions.appendChild(createIconActionBtn(ICONS.trash, 'Mover a la papelera', true, function () { moveNoteToTrash(note.id); }));
        }

        row.appendChild(selectBtn);
        row.appendChild(actions);
        return row;
      }

      function updateLoadMoreButton(total, rendered) {
        const remaining = total - rendered;
        if (remaining > 0) {
          dom.loadMoreBtn.textContent = 'Mostrar ' + Math.min(SIDEBAR_PAGE_SIZE, remaining) + ' más (' + remaining + ' restantes)';
          dom.loadMoreBtn.classList.remove('hidden');
        } else {
          dom.loadMoreBtn.classList.add('hidden');
        }
      }

      function renderNoteListChunked() {
        const container = dom.noteList;
        container.innerHTML = '';

        const showTrash = state.view === 'trash';
        const normalizedQuery = normalizeText(state.searchQuery.trim());
        const total = state.filteredNotes.length;

        dom.sidebarListTitle.textContent = showTrash ? 'Papelera' : 'Clases';
        dom.sidebarListCount.textContent = total > 0 ? ' (' + total + ')' : '';
        dom.sidebarSortBtn.classList.toggle('hidden', showTrash || state.sidebarSortMode !== 'custom');
        dom.newNoteBtn.classList.toggle('hidden', showTrash);
        dom.emptyTrashBtn.classList.toggle('hidden', !showTrash || total === 0);
        dom.tagsSection.classList.toggle('hidden', showTrash);
        dom.trashToggleBtn.classList.toggle('active', showTrash);
        dom.trashToggleBtn.setAttribute('aria-pressed', showTrash ? 'true' : 'false');
        dom.trashToggleLabel.textContent = showTrash ? 'Volver a clases' : 'Papelera';

        if (total === 0) {
          const empty = document.createElement('div');
          empty.className = 'sidebar-empty';
          if (showTrash) empty.textContent = 'La papelera está vacía.';
          else if (normalizedQuery || state.activeTag) empty.textContent = 'No se encontraron clases con ese filtro.';
          else empty.textContent = 'Aún no tienes clases. Pulsa "Nueva clase" para crear la primera.';
          container.appendChild(empty);
          dom.loadMoreBtn.classList.add('hidden');
          return;
        }

        const sliceEnd = Math.min(total, state.visibleCount);
        const fragment = document.createDocumentFragment();
        for (let i = 0; i < sliceEnd; i++) {
          fragment.appendChild(buildNoteRowElement(state.filteredNotes[i], showTrash, normalizedQuery));
        }
        container.appendChild(fragment);
        updateLoadMoreButton(total, sliceEnd);
      }

      /** Agrega solo el siguiente bloque de 50 filas sin redibujar toda la lista ni perder el scroll. */
      function appendNextNoteBatch() {
        const total = state.filteredNotes.length;
        const container = dom.noteList;
        const currentRendered = container.querySelectorAll('.note-row').length;
        if (currentRendered >= total) return;

        const nextEnd = Math.min(total, currentRendered + SIDEBAR_PAGE_SIZE);
        state.visibleCount = Math.max(state.visibleCount, nextEnd);
        const showTrash = state.view === 'trash';
        const normalizedQuery = normalizeText(state.searchQuery.trim());
        const fragment = document.createDocumentFragment();

        for (let i = currentRendered; i < nextEnd; i++) {
          fragment.appendChild(buildNoteRowElement(state.filteredNotes[i], showTrash, normalizedQuery));
        }
        container.appendChild(fragment);
        updateLoadMoreButton(total, nextEnd);
      }

      function createIconActionBtn(iconPath, label, isDanger, onClick) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'icon-btn small' + (isDanger ? ' danger' : '');
        btn.title = label;
        btn.setAttribute('aria-label', label);
        btn.appendChild(createSvg(iconPath, 13));
        btn.addEventListener('click', function (e) { e.stopPropagation(); onClick(); });
        return btn;
      }

      function collectTagCounts() {
        const counts = new Map();
        state.notes.forEach(function (note) {
          if (note.deletedAt) return;
          note.tags.forEach(function (tag) { counts.set(tag, (counts.get(tag) || 0) + 1); });
        });
        return counts;
      }

      function renderTagsSidebar() {
        const container = dom.tagFilterList;
        container.innerHTML = '';
        const tagCounts = collectTagCounts();
        dom.clearTagFilterBtn.classList.toggle('hidden', !state.activeTag);

        if (tagCounts.size === 0) {
          const empty = document.createElement('div');
          empty.className = 'sidebar-empty';
          empty.textContent = 'Añade etiquetas dentro de una clase para filtrar aquí.';
          container.appendChild(empty);
          return;
        }

        const sorted = Array.from(tagCounts.entries()).sort(function (a, b) { return a[0].localeCompare(b[0], 'es'); });
        const maxTags = 40;
        sorted.slice(0, maxTags).forEach(function (entry) {
          const tag = entry[0], count = entry[1];
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'tag-filter-btn' + (state.activeTag === tag ? ' active' : '');
          btn.setAttribute('aria-pressed', state.activeTag === tag ? 'true' : 'false');
          btn.addEventListener('click', function () {
            state.activeTag = state.activeTag === tag ? null : tag;
            runSearchAndRenderSidebar(true);
          });
          const label = document.createElement('span');
          label.className = 'tag-filter-label';
          label.textContent = '#' + tag;
          const cnt = document.createElement('span');
          cnt.className = 'tag-filter-count';
          cnt.textContent = String(count);
          btn.appendChild(label);
          btn.appendChild(cnt);
          container.appendChild(btn);
        });
      }

      function updateCountsUi() {
        const trashCount = state.notes.filter(function (n) { return Boolean(n.deletedAt); }).length;
        dom.trashCount.textContent = String(trashCount);
      }

      /* =====================================================================
         12. OPERACIONES DE CLASES, PAPELERA Y ETIQUETAS
         ===================================================================== */
      async function createNote() {
        const title = await openPromptModal({ title: 'Nueva clase', placeholder: 'Ej. Programación, Historia, Inglés...', confirmText: 'Crear clase' });
        if (!title || !title.trim()) return;

        await flushPendingSave();
        const now = new Date().toISOString();
        const note = {
          id: generateId('clase'),
          title: title.trim(),
          content: '',
          tags: state.activeTag ? [state.activeTag] : [],
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          rev: 0,
          testGroup: null
        };

        const saveRes = await dbSaveSingleNote(note, true);
        if (!saveRes.ok) {
          showStorageAlert('No se pudo crear la clase. ' + saveRes.error);
          return;
        }
        upsertNoteInMemory(saveRes.note);
        rebuildNoteMapAndSort();
        state.view = 'notes';
        state.activeNoteId = saveRes.note.id;
        state.mode = 'edit';
        if (state.db) await dbSetMeta('activeNoteId', state.activeNoteId);
        if (isMobile()) closeMobileSidebar();
        broadcastSync({ type: 'note-updated', noteId: saveRes.note.id, rev: saveRes.note.rev });
        runSearchAndRenderSidebar(false);
        renderWorkspace();
        focusEditorAtGlobalOffset(0, 0);
      }

      async function renameNote(noteId) {
        const note = state.noteMap.get(noteId);
        if (!note) return;
        const newTitle = await openPromptModal({ title: 'Renombrar clase', initialValue: note.title || '', placeholder: 'Nombre de la clase', confirmText: 'Guardar' });
        if (newTitle === null) return;

        const prevTitle = note.title;
        const prevUpdatedAt = note.updatedAt;
        note.title = newTitle.trim() || 'Sin título';
        note.updatedAt = new Date().toISOString();
        indexSingleNote(note);
        const res = await saveNoteNow(note, false);
        if (!res.ok) {
          if (res.conflict && state.activeNoteId !== noteId) {
            note.title = prevTitle;
            note.updatedAt = prevUpdatedAt;
            indexSingleNote(note);
            state.conflictInfo = null;
            dom.conflictBanner.classList.remove('visible');
            setSaveStatus('saved');
            showToast('Esta clase cambió en otra pestaña. Ábrela para resolver el conflicto.', 'error');
          }
          return;
        }
        rebuildNoteMapAndSort();
        runSearchAndRenderSidebar(false);
        if (state.activeNoteId === noteId) renderWorkspace();
      }

      async function moveNoteToTrash(noteId) {
        const note = state.noteMap.get(noteId);
        if (!note || note.deletedAt) return;
        const confirmed = await openConfirmModal({
          title: 'Mover a la papelera',
          message: '¿Mover "' + (note.title || 'Sin título') + '" a la papelera? Podrás recuperarla cuando quieras.',
          confirmText: 'Mover a papelera',
          danger: true
        });
        if (!confirmed) return;

        if (state.saveTimer && state.dirtyNoteId === noteId) { clearTimeout(state.saveTimer); state.saveTimer = null; state.dirtyNoteId = null; }
        note.deletedAt = new Date().toISOString();
        note.updatedAt = note.deletedAt;
        const res = await saveNoteNow(note, true);
        if (!res.ok) return;

        if (state.activeNoteId === noteId) {
          const next = state.notes.find(function (n) { return !n.deletedAt; });
          state.activeNoteId = next ? next.id : null;
          if (state.db) await dbSetMeta('activeNoteId', state.activeNoteId);
        }
        if (state.activeTag && !collectTagCounts().has(state.activeTag)) state.activeTag = null;
        rebuildNoteMapAndSort();
        runSearchAndRenderSidebar(false);
        renderWorkspace();
        showToast('Clase movida a la papelera');
      }

      async function restoreNote(noteId) {
        const note = state.noteMap.get(noteId);
        if (!note || !note.deletedAt) return;
        note.deletedAt = null;
        note.updatedAt = new Date().toISOString();
        const res = await saveNoteNow(note, true);
        if (!res.ok) return;
        rebuildNoteMapAndSort();
        runSearchAndRenderSidebar(false);
        renderWorkspace();
        showToast('Clase restaurada', 'success');
      }

      async function cleanupUnusedImages() {
        if (!state.db) return;
        let dbNotes;
        let dbImages;
        try {
          dbNotes = await dbGetAll(STORE_NOTES);
          dbImages = await dbGetAll(STORE_IMAGES);
        } catch (_) {
          // Si falla la lectura de IndexedDB, no eliminamos imágenes para evitar pérdidas
          return;
        }
        const referenced = new Set();
        dbNotes.forEach(function (n) {
          extractImageIdsFromText(n.content).forEach(function (id) { referenced.add(id); });
        });
        const toDelete = [];
        dbImages.forEach(function (im) {
          if (im && im.id && !referenced.has(im.id)) toDelete.push(im.id);
        });
        if (toDelete.length > 0) {
          await dbDeleteImages(toDelete);
          toDelete.forEach(function (id) { delete state.images[id]; });
        }
      }

      async function permanentlyDeleteNote(noteId) {
        const note = state.noteMap.get(noteId);
        if (!note) return;
        const confirmed = await openConfirmModal({
          title: 'Eliminar definitivamente',
          message: 'Se borrará "' + (note.title || 'Sin título') + '" para siempre. Esta acción no se puede deshacer.',
          confirmText: 'Eliminar para siempre',
          danger: true
        });
        if (!confirmed) return;

        const res = await dbDeleteNotesBatch([noteId]);
        if (!res.ok) { showToast('No se pudo eliminar: ' + res.error, 'error'); return; }
        removeNoteFromMemory(noteId);
        await cleanupUnusedImages();
        broadcastSync({ type: 'note-deleted', noteId: noteId });
        if (state.activeNoteId === noteId) {
          const next = state.notes.find(function (n) { return state.view === 'trash' ? Boolean(n.deletedAt) : !n.deletedAt; });
          state.activeNoteId = next ? next.id : null;
        }
        runSearchAndRenderSidebar(false);
        renderWorkspace();
        showToast('Clase eliminada definitivamente');
      }

      async function emptyTrash() {
        const trashed = state.notes.filter(function (n) { return Boolean(n.deletedAt); });
        if (trashed.length === 0) return;
        const confirmed = await openConfirmModal({
          title: 'Vaciar papelera',
          message: 'Se eliminarán definitivamente ' + trashed.length + (trashed.length === 1 ? ' clase' : ' clases') + '. Esta acción no se puede deshacer.',
          confirmText: 'Vaciar papelera',
          danger: true
        });
        if (!confirmed) return;

        const ids = trashed.map(function (n) { return n.id; });
        const res = await dbDeleteNotesBatch(ids);
        if (!res.ok) { showToast('No se pudo vaciar la papelera: ' + res.error, 'error'); return; }
        ids.forEach(removeNoteFromMemory);
        await cleanupUnusedImages();
        broadcastSync({ type: 'reload-all' });
        if (state.activeNoteId && !state.noteMap.has(state.activeNoteId)) state.activeNoteId = null;
        runSearchAndRenderSidebar(true);
        renderWorkspace();
        showToast('Papelera vaciada');
      }

      async function selectNote(noteId) {
        if (state.activeNoteId === noteId) { if (isMobile()) closeMobileSidebar(); return; }
        if (state.conflictInfo && state.conflictInfo.noteId === state.activeNoteId) {
          const leave = await openConfirmModal({
            title: 'Cambios sin resolver',
            message: 'La clase actual tiene un conflicto con otra pestaña. Si sales ahora, se perderán los cambios sin guardar de esta pestaña.',
            confirmText: 'Salir sin guardar',
            danger: true
          });
          if (!leave) return;
          state.dirtyNoteId = null;
          state.conflictInfo = null;
          dom.conflictBanner.classList.remove('visible');
          setSaveStatus('saved');
        } else {
          await flushPendingSave();
        }
        state.activeNoteId = noteId;
        state.conflictInfo = null;
        dom.conflictBanner.classList.remove('visible');
        const note = getActiveNote();
        if (note && note.deletedAt) state.mode = 'preview';
        if (note && state.searchQuery.trim()) {
          state.activePageIndexByNote.set(note.id, findFirstMatchingPageIndex(note, state.searchQuery));
        }
        state.lastPageFlipDir = null;
        if (state.db && note && !note.deletedAt) dbSetMeta('activeNoteId', noteId).catch(function () {});
        if (isMobile()) closeMobileSidebar();
        dom.noteList.querySelectorAll('.note-row.active').forEach(function (el) { el.classList.remove('active'); });
        const nextRow = Array.from(dom.noteList.querySelectorAll('.note-row')).find(function (el) { return el.dataset.noteId === noteId; });
        if (nextRow) nextRow.classList.add('active');
        renderWorkspace();
      }

      function addTagToActiveNote(rawTag) {
        const note = getActiveNote();
        if (!note || note.deletedAt) return;
        const clean = normalizeTag(rawTag);
        if (!clean) return;
        if (note.tags.includes(clean)) { showToast('Esa etiqueta ya está añadida'); return; }
        note.tags.push(clean);
        note.updatedAt = new Date().toISOString();
        indexSingleNote(note);
        scheduleAutosave(note.id);
        renderTagsSidebar();
        renderNoteTags(note);
      }

      function removeTagFromActiveNote(tag) {
        const note = getActiveNote();
        if (!note || note.deletedAt) return;
        note.tags = note.tags.filter(function (t) { return t !== tag; });
        note.updatedAt = new Date().toISOString();
        indexSingleNote(note);
        if (state.activeTag === tag && !collectTagCounts().has(tag)) state.activeTag = null;
        scheduleAutosave(note.id);
        runSearchAndRenderSidebar(false);
        renderNoteTags(note);
      }

      /* =====================================================================
         13. RENDERIZADO DEL EDITOR, VISTA PREVIA, TOC E IMÁGENES
         ===================================================================== */
      function renderBreadcrumb(note) {
        dom.breadcrumb.textContent = note ? (note.title || 'Sin título') : '';
      }

      function renderNoteTags(note) {
        const container = dom.noteTagsContainer;
        container.innerHTML = '';
        const isEditable = state.mode === 'edit' && !note.deletedAt;

        if (isEditable) {
          note.tags.forEach(function (tag) {
            const chip = document.createElement('span');
            chip.className = 'note-tag-item';
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'note-tag-filter-link';
            btn.textContent = '#' + tag;
            btn.addEventListener('click', function () { state.activeTag = state.activeTag === tag ? null : tag; runSearchAndRenderSidebar(true); });
            const rm = document.createElement('button');
            rm.type = 'button';
            rm.className = 'note-tag-remove';
            rm.textContent = '×';
            rm.setAttribute('aria-label', 'Quitar etiqueta ' + tag);
            rm.addEventListener('click', function () { removeTagFromActiveNote(tag); });
            chip.appendChild(btn); chip.appendChild(rm);
            container.appendChild(chip);
          });

          const addInput = document.createElement('input');
          addInput.type = 'text';
          addInput.className = 'tag-add-input';
          addInput.placeholder = '+ Añadir etiqueta';
          addInput.setAttribute('aria-label', 'Añadir etiqueta y pulsar Enter');
          addInput.maxLength = 34;
          addInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); const v = addInput.value; addInput.value = ''; addTagToActiveNote(v); }
          });
          addInput.addEventListener('blur', function () {
            if (addInput.value.trim()) { const v = addInput.value; addInput.value = ''; addTagToActiveNote(v); }
          });
          container.appendChild(addInput);
        } else if (note.tags.length === 0) {
          const none = document.createElement('span');
          none.textContent = 'Sin etiquetas';
          container.appendChild(none);
        } else {
          note.tags.forEach(function (tag) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'note-tag-filter-link';
            btn.textContent = '#' + tag;
            btn.addEventListener('click', function () { state.activeTag = state.activeTag === tag ? null : tag; runSearchAndRenderSidebar(true); });
            container.appendChild(btn);
          });
        }
      }

      function renderNoteStats(note) {
        const pages = splitNotePages(note.content);
        const words = countWords(pages.join('\n'));
        const parts = [];
        const updated = formatDate(note.updatedAt);
        if (updated) parts.push(updated);
        if (pages.length > 1) parts.push(pages.length + ' hojas');
        parts.push(words + (words === 1 ? ' palabra' : ' palabras'));
        dom.noteStats.textContent = parts.join(' · ');
      }

      function extractLineImages(line) {
        const results = [];
        const regex = /!\[([^\]]*)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g;
        let match;
        while ((match = regex.exec(String(line || ''))) !== null) {
          const alt = match[1].trim();
          const rawSrc = match[2].trim();
          const localMatch = rawSrc.match(/^img:\/\/([a-zA-Z0-9_-]+)$/);
          if (localMatch) {
            const id = localMatch[1];
            const imgObj = state.images[id];
            const valid = Boolean(imgObj && isSafeImageDataUrl(imgObj.dataUrl));
            results.push({
              alt: alt || (imgObj && imgObj.name) || 'Imagen',
              src: rawSrc,
              localId: id,
              dataUrl: valid ? imgObj.dataUrl : '',
              isMissing: !valid,
              isExternal: false
            });
            continue;
          }
          const safeUrl = sanitizeUrl(rawSrc);
          if (safeUrl && /^https?:\/\//i.test(safeUrl)) {
            results.push({
              alt: alt || 'Imagen',
              src: safeUrl,
              localId: null,
              dataUrl: safeUrl,
              isMissing: false,
              isExternal: true
            });
          }
        }
        return results;
      }

      function parseEditorSegments(rawContent) {
        const lines = String(rawContent || '').replace(/\r\n?/g, '\n').split('\n');
        const segments = [];
        let textBuf = [];
        let inFence = false;
        let fenceMarker = '';

        function flushTextBuf() {
          if (textBuf.length > 0) {
            segments.push({ type: 'text', value: textBuf.join('\n'), virtual: false });
            textBuf = [];
          }
        }

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const fenceMatch = line.match(/^(`{3,})\s*([^\s`]*)\s*$/);
          if (!inFence && fenceMatch) {
            inFence = true;
            fenceMarker = fenceMatch[1];
            textBuf.push(line);
            continue;
          }
          if (inFence) {
            textBuf.push(line);
            if (line.trim().startsWith(fenceMarker)) {
              inFence = false;
              fenceMarker = '';
            }
            continue;
          }

          const imgs = extractLineImages(line);
          if (imgs.length > 0) {
            flushTextBuf();
            if (segments.length === 0 || segments[segments.length - 1].type !== 'text') {
              segments.push({ type: 'text', value: '', virtual: true });
            }
            segments.push({ type: 'image-line', value: line, images: imgs });
          } else {
            textBuf.push(line);
          }
        }

        flushTextBuf();
        if (segments.length === 0) {
          segments.push({ type: 'text', value: '', virtual: false });
        } else if (segments[segments.length - 1].type !== 'text') {
          segments.push({ type: 'text', value: '', virtual: true });
        }
        return segments;
      }

      function serializeEditorSegments(segments) {
        const parts = [];
        for (let i = 0; i < segments.length; i++) {
          const seg = segments[i];
          if (seg.type === 'text' && seg.virtual && seg.value === '') continue;
          parts.push(seg.value);
        }
        return parts.join('\n');
      }

      function getEditorStructureKey(segments) {
        return segments.map(function (seg) {
          if (seg.type !== 'image-line') return 'T';
          return 'I:' + seg.images.map(function (im) {
            return (im.localId || im.src) + (im.isMissing ? '?' : '');
          }).join(',');
        }).join('|');
      }

      function getEditorSegmentElements() {
        return Array.from(dom.noteEditorBlocks.querySelectorAll('[data-seg-idx]'));
      }

      function getEditorInputElByIndex(idx) {
        return dom.noteEditorBlocks.querySelector('[data-seg-idx="' + idx + '"]');
      }

      function getActiveEditorEl() {
        const active = document.activeElement;
        if (active && dom.noteEditorBlocks.contains(active) && active.hasAttribute('data-seg-idx')) {
          return active;
        }
        if (state.activeEditorIndex >= 0) {
          const remembered = getEditorInputElByIndex(state.activeEditorIndex);
          if (remembered) return remembered;
        }
        const all = getEditorSegmentElements();
        return all.length > 0 ? all[all.length - 1] : null;
      }

      function getPreferredTextEditorEl() {
        const active = getActiveEditorEl();
        if (active && active.classList.contains('editor-segment-textarea')) return active;
        const textareas = Array.from(dom.noteEditorBlocks.querySelectorAll('.editor-segment-textarea'));
        return textareas.length > 0 ? textareas[textareas.length - 1] : null;
      }

      function getGlobalSelectionFromEditor() {
        const segs = state.editorSegments;
        if (!segs || segs.length === 0) return { start: 0, end: 0 };
        const el = getActiveEditorEl();
        const targetIdx = el ? Number(el.getAttribute('data-seg-idx')) : segs.length - 1;
        const localStart = el ? (el.selectionStart || 0) : 0;
        const localEnd = el ? (el.selectionEnd || 0) : 0;

        let offset = 0;
        let emittedCount = 0;
        for (let i = 0; i < segs.length; i++) {
          const seg = segs[i];
          const emitted = !(seg.type === 'text' && seg.virtual && seg.value === '');
          if (i === targetIdx) {
            const base = emitted ? (emittedCount > 0 ? offset + 1 : offset) : (emittedCount > 0 ? offset + 1 : 0);
            if (!emitted) {
              return { start: base, end: base };
            }
            return { start: base + localStart, end: base + localEnd };
          }
          if (emitted) {
            offset = emittedCount > 0 ? offset + 1 + seg.value.length : seg.value.length;
            emittedCount++;
          }
        }
        return { start: offset, end: offset };
      }

      function resolveGlobalOffsetToSegment(globalOffset) {
        const segs = state.editorSegments;
        if (!segs || segs.length === 0) return { index: 0, offset: 0 };
        const target = Math.max(0, Number(globalOffset) || 0);
        let offset = 0;
        let emittedCount = 0;
        let lastEmittedIdx = -1;

        for (let i = 0; i < segs.length; i++) {
          const seg = segs[i];
          const emitted = !(seg.type === 'text' && seg.virtual && seg.value === '');
          if (!emitted) continue;
          const segStart = emittedCount > 0 ? offset + 1 : offset;
          const segEnd = segStart + seg.value.length;
          if (target <= segEnd) {
            return { index: i, offset: Math.max(0, target - segStart) };
          }
          offset = segEnd;
          emittedCount++;
          lastEmittedIdx = i;
        }
        const fallbackIdx = lastEmittedIdx >= 0 ? lastEmittedIdx : segs.length - 1;
        return { index: fallbackIdx, offset: segs[fallbackIdx].value.length };
      }

      function focusEditorAtGlobalOffset(globalStart, globalEnd) {
        const startPos = resolveGlobalOffsetToSegment(globalStart);
        const endPos = resolveGlobalOffsetToSegment(globalEnd !== undefined ? globalEnd : globalStart);
        const el = getEditorInputElByIndex(startPos.index);
        if (!el) return;
        state.activeEditorIndex = startPos.index;
        el.focus();
        const len = el.value.length;
        const s = Math.min(startPos.offset, len);
        const e = endPos.index === startPos.index ? Math.min(endPos.offset, len) : s;
        try { el.setSelectionRange(s, e); } catch (_) {}
      }

      function focusEditorSegment(segIdx, offset) {
        const el = getEditorInputElByIndex(segIdx);
        if (!el) return;
        state.activeEditorIndex = segIdx;
        el.focus();
        const pos = offset === 'end' ? el.value.length : Math.max(0, Math.min(Number(offset) || 0, el.value.length));
        try { el.setSelectionRange(pos, pos); } catch (_) {}
      }

      function resizeSingleTextarea(el) {
        if (!el) return;
        el.style.height = 'auto';
        if (el.classList.contains('solo')) {
          el.style.height = Math.max(440, el.scrollHeight) + 'px';
        } else if (el.classList.contains('trailing')) {
          el.style.height = Math.max(180, el.scrollHeight) + 'px';
        } else {
          el.style.height = Math.max(24, el.scrollHeight) + 'px';
        }
      }

      function autoResizeTextarea() {
        const inputs = dom.noteEditorBlocks.querySelectorAll('.editor-segment-textarea, .editor-image-link-input');
        inputs.forEach(resizeSingleTextarea);
      }

      function syncNoteContentFromSegments(note, updateStats) {
        if (!note) return;
        setActivePageContent(note, serializeEditorSegments(state.editorSegments));
        note.updatedAt = new Date().toISOString();
        indexSingleNote(note);
        scheduleAutosave(note.id);
        if (updateStats) renderNoteStats(note);
      }

      function buildLiveHighlightHtml(rawText) {
        const map = {
          amarillo: 'amarillo', yellow: 'amarillo',
          verde: 'verde', green: 'verde',
          rosa: 'rosa', pink: 'rosa',
          azul: 'azul', blue: 'azul',
          naranja: 'naranja', orange: 'naranja',
          morado: 'morado', purple: 'morado'
        };
        const text = String(rawText || '');
        const lines = text.split('\n');
        const chunks = [];
        let buf = [];
        let inFence = false;
        let fenceMarker = '';

        function renderChunk(chunkText) {
          const clean = chunkText.replace(/[\u0001\u0002]/g, '');
          const codeTokens = [];
          const withPlaceholders = clean.replace(/`([^`\n]+)`/g, function (full) {
            const idx = codeTokens.length;
            codeTokens.push(escapeHtml(full));
            return '\u0001K' + idx + '\u0002';
          });
          let html = escapeHtml(withPlaceholders);
          const hlTokens = [];
          html = html.replace(/==(amarillo|verde|rosa|azul|naranja|morado|yellow|green|pink|blue|orange|purple):((?:(?!==)[\s\S])+?)==/gi, function (_, rawColor, inner) {
            const key = map[String(rawColor).toLowerCase()] || 'amarillo';
            const idx = hlTokens.length;
            hlTokens.push('==' + rawColor + ':<mark class="hl-live hl-' + key + '">' + inner + '</mark>==');
            return '\u0001H' + idx + '\u0002';
          });
          html = html.replace(/==(?![\s=])((?:(?!==)[\s\S])+?)(?<![\s=])==/g, function (_, inner) {
            const idx = hlTokens.length;
            hlTokens.push('==<mark class="hl-live hl-amarillo">' + inner + '</mark>==');
            return '\u0001H' + idx + '\u0002';
          });
          html = html.replace(/\u0001H(\d+)\u0002/g, function (_, idx) { return hlTokens[Number(idx)] || ''; });
          return html.replace(/\u0001K(\d+)\u0002/g, function (_, idx) { return codeTokens[Number(idx)] || ''; });
        }

        function flushBuf() {
          if (buf.length === 0) return;
          chunks.push(renderChunk(buf.join('\n')));
          buf = [];
        }

        for (let i = 0; i < lines.length; i++) {
          const ln = lines[i];
          const fenceMatch = ln.match(/^(`{3,})\s*([^\s`]*)\s*$/);
          if (!inFence && fenceMatch) {
            flushBuf();
            inFence = true;
            fenceMarker = fenceMatch[1];
            chunks.push(escapeHtml(ln));
            continue;
          }
          if (inFence) {
            chunks.push(escapeHtml(ln));
            if (ln.trim().startsWith(fenceMarker)) {
              inFence = false;
              fenceMarker = '';
            }
            continue;
          }
          buf.push(ln);
        }
        flushBuf();
        let out = chunks.join('\n');
        if (text.endsWith('\n')) out += ' ';
        return out;
      }

      function updateHighlightBackdrop(ta) {
        if (!ta || !ta._hlBackdrop) return;
        ta._hlBackdrop.innerHTML = buildLiveHighlightHtml(ta.value);
      }

      function rebuildInlineEditor(note, options) {
        const opts = options || {};
        if (!note) {
          dom.noteEditorBlocks.innerHTML = '';
          state.editorSegments = [];
          state.editorRenderedNoteId = null;
          state.editorRenderedPageIndex = 0;
          state.editorRenderedKey = '';
          return;
        }
        const savedSel = opts.preserveSelection ? getGlobalSelectionFromEditor() : null;
        const pageIdx = getActivePageIndex(note);
        const segments = parseEditorSegments(getActivePageContent(note));
        const key = getEditorStructureKey(segments);
        const hasImages = segments.some(function (s) { return s.type === 'image-line'; });

        state.editorSegments = segments;
        state.editorRenderedNoteId = note.id;
        state.editorRenderedPageIndex = pageIdx;
        state.editorRenderedKey = key;

        const frag = document.createDocumentFragment();
        segments.forEach(function (seg, idx) {
          if (seg.type === 'text') {
            const isSolo = !hasImages && segments.length === 1;
            const isTrailing = hasImages && idx === segments.length - 1;

            const wrap = document.createElement('div');
            wrap.className = 'editor-text-wrap' + (isSolo ? ' solo' : (isTrailing ? ' trailing' : ''));

            const backdrop = document.createElement('div');
            backdrop.className = 'editor-highlight-backdrop';
            backdrop.setAttribute('aria-hidden', 'true');

            const ta = document.createElement('textarea');
            ta.className = 'editor-segment-textarea' + (isSolo ? ' solo' : (isTrailing ? ' trailing' : ' compact'));
            ta.setAttribute('data-seg-idx', String(idx));
            ta.setAttribute('aria-label', isSolo ? 'Contenido de la nota en Markdown' : 'Texto de la nota');
            ta.rows = 1;
            ta.value = seg.value;
            ta._hlBackdrop = backdrop;
            backdrop.innerHTML = buildLiveHighlightHtml(seg.value);
            if (isSolo) {
              ta.placeholder = 'Escribe tu nota en Markdown...\n\nPuedes pegar capturas o imágenes con Ctrl+V, o arrastrarlas aquí.';
            } else if (isTrailing && seg.value === '') {
              ta.placeholder = 'Escribe debajo de la imagen...';
            }

            ta.addEventListener('focus', function () { state.activeEditorIndex = idx; });
            ta.addEventListener('input', function () {
              const activeNote = getActiveNote();
              if (!activeNote || activeNote.deletedAt) return;
              seg.value = ta.value;
              updateHighlightBackdrop(ta);
              resizeSingleTextarea(ta);
              syncNoteContentFromSegments(activeNote, false);
              if (state.previewTimer) clearTimeout(state.previewTimer);
              state.previewTimer = setTimeout(function () {
                state.previewTimer = null;
                renderNoteStats(activeNote);
                if (state.mode === 'edit' && !activeNote.deletedAt) {
                  const nextKey = getEditorStructureKey(parseEditorSegments(getActivePageContent(activeNote)));
                  if (nextKey !== state.editorRenderedKey) {
                    rebuildInlineEditor(activeNote, { preserveSelection: true });
                  }
                } else if (state.mode === 'preview') {
                  renderPreviewContent(activeNote);
                }
                if (state.searchQuery.trim()) runSearchAndRenderSidebar(false);
              }, DEBOUNCE_MS);
            });
            ta.addEventListener('keydown', function (e) {
              const hasModOrAlt = e.altKey || e.ctrlKey || e.metaKey;
              if (e.key === 'Tab' && !hasModOrAlt) {
                e.preventDefault();
                replaceTextareaRangeUndoable(ta, ta.selectionStart, ta.selectionEnd, '  ', ta.selectionStart + 2, ta.selectionStart + 2);
                seg.value = ta.value;
                updateHighlightBackdrop(ta);
                resizeSingleTextarea(ta);
                const activeNote = getActiveNote();
                if (activeNote && !activeNote.deletedAt) syncNoteContentFromSegments(activeNote, false);
                return;
              }
              if (e.key === 'Backspace' && !hasModOrAlt && ta.selectionStart === 0 && ta.selectionEnd === 0 && idx > 0) {
                if (seg.value === '' && !seg.virtual) {
                  e.preventDefault();
                  seg.virtual = true;
                  const activeNote = getActiveNote();
                  if (activeNote && !activeNote.deletedAt) syncNoteContentFromSegments(activeNote, true);
                  focusEditorSegment(idx - 1, 'end');
                  return;
                }
                e.preventDefault();
                focusEditorSegment(idx - 1, 'end');
                return;
              }
              if (e.key === 'ArrowUp' && !hasModOrAlt && !e.shiftKey && !ta.value.slice(0, ta.selectionStart).includes('\n') && idx > 0) {
                e.preventDefault();
                focusEditorSegment(idx - 1, 'end');
                return;
              }
              if (e.key === 'ArrowDown' && !hasModOrAlt && !e.shiftKey && !ta.value.slice(ta.selectionEnd).includes('\n') && idx < segments.length - 1) {
                e.preventDefault();
                focusEditorSegment(idx + 1, 0);
              }
            });
            wrap.appendChild(backdrop);
            wrap.appendChild(ta);
            frag.appendChild(wrap);
            return;
          }

          // Bloque de línea con imagen: link editable arriba + foto real inmediatamente debajo
          const block = document.createElement('div');
          block.className = 'editor-image-block';

          const linkInput = document.createElement('textarea');
          linkInput.className = 'editor-image-link-input';
          linkInput.rows = 1;
          linkInput.value = seg.value;
          linkInput.setAttribute('data-seg-idx', String(idx));
          linkInput.setAttribute('aria-label', 'Enlace Markdown de la imagen');
          linkInput.spellcheck = false;

          linkInput.addEventListener('focus', function () { state.activeEditorIndex = idx; });
          linkInput.addEventListener('input', function () {
            const activeNote = getActiveNote();
            if (!activeNote || activeNote.deletedAt) return;
            seg.value = linkInput.value.replace(/\r?\n/g, ' ');
            if (seg.value !== linkInput.value) linkInput.value = seg.value;
            resizeSingleTextarea(linkInput);
            syncNoteContentFromSegments(activeNote, false);
            if (seg.value.trim() === '') {
              rebuildInlineEditor(activeNote, { focusSegIndex: Math.max(0, idx - 1), focusSegOffset: 'end' });
              return;
            }
            if (state.previewTimer) clearTimeout(state.previewTimer);
            state.previewTimer = setTimeout(function () {
              state.previewTimer = null;
              renderNoteStats(activeNote);
              const updatedImgs = extractLineImages(seg.value);
              if (updatedImgs.length > 0) {
                const oldKey = seg.images.map(function (im) { return (im.localId || im.src) + (im.isMissing ? '?' : ''); }).join(',');
                const newKey = updatedImgs.map(function (im) { return (im.localId || im.src) + (im.isMissing ? '?' : ''); }).join(',');
                if (oldKey !== newKey) {
                  seg.images = updatedImgs;
                  state.editorRenderedKey = getEditorStructureKey(state.editorSegments);
                  renderImagePreviewList(previewList, seg);
                }
              }
              if (state.searchQuery.trim()) runSearchAndRenderSidebar(false);
            }, DEBOUNCE_MS);
          });
          linkInput.addEventListener('blur', function () {
            const activeNote = getActiveNote();
            if (!activeNote || activeNote.deletedAt || state.mode !== 'edit') return;
            if (extractLineImages(seg.value).length === 0) {
              setTimeout(function () {
                const cur = getActiveNote();
                if (!cur || cur.id !== activeNote.id || state.mode !== 'edit') return;
                const activeEl = document.activeElement;
                if (activeEl && activeEl.getAttribute && activeEl.getAttribute('data-seg-idx') === String(idx)) return;
                const nextKey = getEditorStructureKey(parseEditorSegments(getActivePageContent(cur)));
                if (nextKey !== state.editorRenderedKey) {
                  rebuildInlineEditor(cur, { preserveSelection: false });
                }
              }, 0);
            }
          });
          linkInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
              e.preventDefault();
              const s = linkInput.selectionStart, end = linkInput.selectionEnd;
              const before = linkInput.value.slice(0, s);
              const after = linkInput.value.slice(end);
              const activeNote = getActiveNote();
              if (after.length === 0 && idx + 1 < segments.length) {
                focusEditorSegment(idx + 1, 0);
                return;
              }
              seg.value = before;
              linkInput.value = before;
              const nextSeg = segments[idx + 1];
              if (nextSeg && nextSeg.type === 'text') {
                nextSeg.value = nextSeg.virtual && nextSeg.value === '' ? after : after + '\n' + nextSeg.value;
                nextSeg.virtual = false;
              }
              if (activeNote && !activeNote.deletedAt) syncNoteContentFromSegments(activeNote, true);
              rebuildInlineEditor(activeNote, { focusSegIndex: idx + 1, focusSegOffset: 0 });
              return;
            }
            if (e.key === 'ArrowUp' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && idx > 0) {
              e.preventDefault();
              focusEditorSegment(idx - 1, 'end');
              return;
            }
            if (e.key === 'ArrowDown' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && idx < segments.length - 1) {
              e.preventDefault();
              focusEditorSegment(idx + 1, 0);
            }
          });

          const previewList = document.createElement('div');
          previewList.className = 'editor-image-preview-list';
          renderImagePreviewList(previewList, seg);

          block.appendChild(linkInput);
          block.appendChild(previewList);
          frag.appendChild(block);
        });

        dom.noteEditorBlocks.innerHTML = '';
        dom.noteEditorBlocks.appendChild(frag);
        autoResizeTextarea();

        if (opts.focusSegIndex !== undefined) {
          focusEditorSegment(Math.min(opts.focusSegIndex, segments.length - 1), opts.focusSegOffset !== undefined ? opts.focusSegOffset : 0);
        } else if (opts.focusAfterImageId) {
          const imgIdx = segments.findIndex(function (s) {
            return s.type === 'image-line' && s.images.some(function (im) { return im.localId === opts.focusAfterImageId; });
          });
          if (imgIdx >= 0 && imgIdx + 1 < segments.length) {
            focusEditorSegment(imgIdx + 1, 0);
          } else {
            focusEditorSegment(segments.length - 1, 'end');
          }
        } else if (opts.preserveSelection && savedSel) {
          focusEditorAtGlobalOffset(savedSel.start, savedSel.end);
        }
      }

      function renderImagePreviewList(container, seg) {
        container.innerHTML = '';
        seg.images.forEach(function (im) {
          if (im.isMissing) {
            const miss = document.createElement('div');
            miss.className = 'editor-image-missing';
            miss.textContent = 'Imagen no disponible' + (im.alt ? ': ' + im.alt : '');
            container.appendChild(miss);
            return;
          }
          const fig = document.createElement('div');
          fig.className = 'editor-image-figure';

          const imgEl = document.createElement('img');
          imgEl.src = im.dataUrl;
          imgEl.alt = im.alt || 'Imagen';
          imgEl.loading = 'lazy';
          if (im.isExternal) imgEl.referrerPolicy = 'no-referrer';
          imgEl.addEventListener('click', function () {
            openLightbox(im.dataUrl, im.alt || 'Imagen');
          });
          fig.appendChild(imgEl);

          const rmBtn = document.createElement('button');
          rmBtn.type = 'button';
          rmBtn.className = 'editor-image-remove';
          rmBtn.textContent = '×';
          rmBtn.title = 'Eliminar imagen';
          rmBtn.setAttribute('aria-label', 'Eliminar imagen ' + (im.alt || ''));
          rmBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            if (im.localId) {
              removeImageFromActiveNote(im.localId);
            } else {
              removeExternalImageLineFromActiveNote(seg.value, im.src);
            }
          });
          fig.appendChild(rmBtn);
          container.appendChild(fig);
        });
      }

      async function removeExternalImageLineFromActiveNote(rawLine, srcUrl) {
        const note = getActiveNote();
        if (!note || note.deletedAt) return;
        const confirmed = await openConfirmModal({ title: 'Eliminar imagen', message: 'Se quitará el enlace de esta imagen de la clase.', confirmText: 'Eliminar', danger: true });
        if (!confirmed) return;
        const escaped = String(srcUrl || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const imgRe = new RegExp('\\n?!\\[[^\\]]*\\]\\(' + escaped + '\\)\\n?', 'g');
        note.content = serializeNotePages(parseNotePages(note.content).map(function (page) {
          return {
            title: page.title,
            content: page.content.replace(imgRe, '\n').replace(/\n{3,}/g, '\n\n').trimEnd()
          };
        }));
        note.updatedAt = new Date().toISOString();
        indexSingleNote(note);
        await saveNoteNow(note, false);
        renderWorkspace();
        showToast('Imagen eliminada');
      }

      function renderPreviewContent(note) {
        if (!note) return;
        const pages = splitNotePages(note.content);
        const pageIdx = getActivePageIndex(note);
        const pageContent = pages[pageIdx] || '';
        if (pageContent.trim()) {
          const rendered = renderMarkdownWithToc(pageContent);
          dom.noteContentPreview.innerHTML = rendered.html;
          renderNoteToc(rendered.headings);
        } else {
          dom.noteContentPreview.innerHTML = pages.length > 1
            ? '<p class="preview-empty">Esta hoja está vacía.</p>'
            : '<p class="preview-empty">Esta clase aún no tiene contenido.</p>';
          renderNoteToc([]);
        }
      }

      function scrollToHeading(headingId) {
        const target = Array.from(dom.noteContentPreview.querySelectorAll('h1, h2, h3')).find(function (el) { return el.id === headingId; });
        if (!target) return;
        const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
        target.classList.remove('heading-highlight');
        void target.offsetWidth;
        target.classList.add('heading-highlight');
        setTimeout(function () { target.classList.remove('heading-highlight'); }, 1200);
      }

      function renderNoteToc(headings) {
        const container = dom.noteToc;
        container.innerHTML = '';
        if (!headings || headings.length === 0) { container.classList.add('hidden'); return; }
        container.classList.remove('hidden');
        container.classList.toggle('open', Boolean(state.tocOpen));

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'note-toc-toggle';
        toggleBtn.setAttribute('aria-expanded', state.tocOpen ? 'true' : 'false');
        toggleBtn.addEventListener('click', function () {
          state.tocOpen = !state.tocOpen;
          container.classList.toggle('open', state.tocOpen);
          toggleBtn.setAttribute('aria-expanded', state.tocOpen ? 'true' : 'false');
        });

        const left = document.createElement('span');
        left.className = 'note-toc-toggle-left';
        const chev = createSvg(ICONS.chevron, 14);
        chev.classList.add('note-toc-chevron');
        left.appendChild(chev);
        const titleSpan = document.createElement('span');
        titleSpan.textContent = 'Contenido';
        left.appendChild(titleSpan);

        const countSpan = document.createElement('span');
        countSpan.className = 'note-toc-count';
        countSpan.textContent = String(headings.length);
        toggleBtn.appendChild(left);
        toggleBtn.appendChild(countSpan);

        const list = document.createElement('ol');
        list.className = 'note-toc-list';
        headings.forEach(function (h) {
          const li = document.createElement('li');
          li.className = 'note-toc-item level-' + h.level;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'note-toc-link';
          btn.textContent = h.text;
          btn.addEventListener('click', function () { scrollToHeading(h.id); });
          li.appendChild(btn);
          list.appendChild(li);
        });

        container.appendChild(toggleBtn);
        container.appendChild(list);
      }

      function renderWorkspace() {
        const note = getActiveNote();
        const isTrashed = Boolean(note && note.deletedAt);
        const isEditing = state.mode === 'edit' && !isTrashed;

        dom.editModeBtn.classList.toggle('active', isEditing);
        dom.editModeBtn.setAttribute('aria-pressed', isEditing ? 'true' : 'false');
        dom.editModeBtn.disabled = isTrashed;
        dom.previewModeBtn.classList.toggle('active', !isEditing);
        dom.previewModeBtn.setAttribute('aria-pressed', !isEditing ? 'true' : 'false');
        dom.downloadMdBtn.disabled = !note;
        dom.trashNoteBanner.classList.toggle('visible', isTrashed);

        renderBreadcrumb(note);

        if (!note) {
          dom.noteWorkspace.classList.add('hidden');
          dom.emptyState.classList.remove('hidden');
          dom.emptyStateActions.innerHTML = '';
          dom.emptyStateTitle.textContent = state.view === 'trash' ? 'Papelera seleccionada' : 'Empieza creando tu primera clase';
          dom.emptyStateText.textContent = state.view === 'trash'
            ? 'Elige una clase eliminada en la barra lateral para verla o restaurarla.'
            : 'Cada clase tiene su propio archivo guardado individualmente en IndexedDB.';
          if (state.view !== 'trash') {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn btn-primary';
            btn.textContent = 'Nueva clase';
            btn.addEventListener('click', createNote);
            dom.emptyStateActions.appendChild(btn);
          }
          return;
        }

        dom.emptyState.classList.add('hidden');
        dom.noteWorkspace.classList.remove('hidden');
        if (dom.noteTitleInput.value !== note.title) dom.noteTitleInput.value = note.title;
        dom.noteTitlePreview.textContent = note.title || 'Sin título';

        dom.noteTitleInput.classList.toggle('hidden', !isEditing);
        dom.noteTitlePreview.classList.toggle('hidden', isEditing);
        dom.mdToolbar.classList.toggle('hidden', !isEditing);
        dom.noteEditorBlocks.classList.toggle('hidden', !isEditing);
        dom.noteContentPreview.classList.toggle('hidden', isEditing);

        const pages = parseNotePages(note.content);
        const activePageIdx = getActivePageIndex(note);
        const activePageObj = pages[activePageIdx] || { title: '', content: '' };
        if (dom.bookPageStage) {
          dom.bookPageStage.classList.toggle('is-book', pages.length > 1);
          if (state.lastPageFlipDir) {
            const flipClass = state.lastPageFlipDir === 'prev' ? 'flip-prev' : 'flip-next';
            state.lastPageFlipDir = null;
            dom.bookPageStage.classList.remove('flip-next', 'flip-prev');
            void dom.bookPageStage.offsetWidth;
            dom.bookPageStage.classList.add(flipClass);
          }
        }
        if (dom.bookPageHeader) {
          const showHeader = pages.length > 1 || Boolean(activePageObj.title);
          dom.bookPageHeader.classList.toggle('hidden', !showHeader);
          if (dom.bookPageBadge) dom.bookPageBadge.textContent = 'Hoja ' + (activePageIdx + 1);
          if (dom.pageTitleInput) {
            dom.pageTitleInput.classList.toggle('hidden', !isEditing);
            if (document.activeElement !== dom.pageTitleInput && dom.pageTitleInput.value !== activePageObj.title) {
              dom.pageTitleInput.value = activePageObj.title;
            }
          }
          if (dom.pageTitlePreview) {
            dom.pageTitlePreview.classList.toggle('hidden', isEditing);
            dom.pageTitlePreview.textContent = getPageDisplayName(activePageObj, activePageIdx);
          }
        }

        renderNoteTags(note);
        renderNoteStats(note);

        if (isEditing) {
          dom.noteToc.classList.add('hidden');
          dom.noteImagesStrip.classList.add('hidden');
          const activePageText = activePageObj.content || '';
          const desiredKey = getEditorStructureKey(parseEditorSegments(activePageText));
          const serializedCurrent = serializeEditorSegments(state.editorSegments);
          if (
            state.editorRenderedNoteId !== note.id ||
            state.editorRenderedPageIndex !== activePageIdx ||
            state.editorRenderedKey !== desiredKey ||
            serializedCurrent !== activePageText
          ) {
            const sameNoteAndPage = state.editorRenderedNoteId === note.id && state.editorRenderedPageIndex === activePageIdx;
            rebuildInlineEditor(note, { preserveSelection: sameNoteAndPage && dom.noteEditorBlocks.contains(document.activeElement) });
          } else {
            autoResizeTextarea();
          }
        } else {
          dom.noteImagesStrip.classList.add('hidden');
          renderPreviewContent(note);
        }

        renderBookPageBar(note, isEditing, isTrashed);
        if (dom.pageIndexPanel && !dom.pageIndexPanel.classList.contains('hidden')) {
          renderPageIndexPanel(note, isTrashed);
        }
      }

      function closePageIndexPanel() {
        if (dom.pageIndexPanel) dom.pageIndexPanel.classList.add('hidden');
        const btn = dom.pageIndicatorWrap ? dom.pageIndicatorWrap.querySelector('#pageIndexBtn') : null;
        if (btn) {
          btn.classList.remove('open');
          btn.setAttribute('aria-expanded', 'false');
        }
      }

      function togglePageIndexPanel() {
        if (!dom.pageIndexPanel) return;
        const note = getActiveNote();
        if (!note) return;
        const willOpen = dom.pageIndexPanel.classList.contains('hidden');
        if (!willOpen) {
          closePageIndexPanel();
          return;
        }
        renderPageIndexPanel(note, Boolean(note.deletedAt));
        dom.pageIndexPanel.classList.remove('hidden');
        const btn = dom.pageIndicatorWrap ? dom.pageIndicatorWrap.querySelector('#pageIndexBtn') : null;
        if (btn) {
          btn.classList.add('open');
          btn.setAttribute('aria-expanded', 'true');
        }
      }

      function renderPageIndexPanel(note, isTrashed) {
        if (!dom.pageIndexList || !note) return;
        const pages = parseNotePages(note.content);
        const current = getActivePageIndex(note);
        if (dom.pageIndexPanelTitle) {
          dom.pageIndexPanelTitle.textContent = pages.length === 1
            ? 'Hojas de la clase (1)'
            : 'Hojas de la clase (' + pages.length + ')';
        }
        if (dom.pageIndexAddBtn) {
          dom.pageIndexAddBtn.classList.toggle('hidden', isTrashed);
          dom.pageIndexAddBtn.disabled = isTrashed;
        }
        dom.pageIndexList.innerHTML = '';

        pages.forEach(function (page, idx) {
          const row = document.createElement('div');
          row.className = 'page-index-row' + (idx === current ? ' active' : '');

          const mainBtn = document.createElement('button');
          mainBtn.type = 'button';
          mainBtn.className = 'page-index-row-main';
          mainBtn.addEventListener('click', function () {
            closePageIndexPanel();
            goToPage(idx);
          });

          const numBadge = document.createElement('span');
          numBadge.className = 'page-index-num';
          numBadge.textContent = String(idx + 1);

          const textWrap = document.createElement('span');
          textWrap.className = 'page-index-text';

          const nameSpan = document.createElement('span');
          nameSpan.className = 'page-index-name' + (page.title ? '' : ' unnamed');
          nameSpan.textContent = getPageDisplayName(page, idx);

          const previewRaw = String(page.content || '')
            .replace(/!\[[^\]]*\]\([^)]+\)/g, '[imagen]')
            .replace(/^[#>\-*+\s]+/gm, '')
            .replace(/\s+/g, ' ')
            .trim();
          const snippetSpan = document.createElement('span');
          snippetSpan.className = 'page-index-snippet';
          snippetSpan.textContent = previewRaw ? previewRaw.slice(0, 72) : 'Hoja vacía';

          textWrap.appendChild(nameSpan);
          textWrap.appendChild(snippetSpan);
          mainBtn.appendChild(numBadge);
          mainBtn.appendChild(textWrap);

          const meta = document.createElement('span');
          meta.className = 'page-index-row-meta';
          const wc = countWords(page.content);
          meta.textContent = wc + (wc === 1 ? ' pal.' : ' pal.');

          row.appendChild(mainBtn);
          row.appendChild(meta);

          if (!isTrashed) {
            const actions = document.createElement('div');
            actions.className = 'page-index-row-actions';

            const renameBtn = document.createElement('button');
            renameBtn.type = 'button';
            renameBtn.className = 'page-index-action-btn';
            renameBtn.title = 'Renombrar hoja ' + (idx + 1);
            renameBtn.setAttribute('aria-label', 'Renombrar ' + getPageDisplayName(page, idx));
            renameBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>';
            renameBtn.addEventListener('click', function (e) {
              e.stopPropagation();
              renamePageAt(idx);
            });
            actions.appendChild(renameBtn);

            if (pages.length > 1) {
              const delBtn = document.createElement('button');
              delBtn.type = 'button';
              delBtn.className = 'page-index-action-btn danger';
              delBtn.title = 'Eliminar hoja ' + (idx + 1);
              delBtn.setAttribute('aria-label', 'Eliminar ' + getPageDisplayName(page, idx));
              delBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path></svg>';
              delBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                deletePageAt(idx);
              });
              actions.appendChild(delBtn);
            }

            row.appendChild(actions);
          }

          dom.pageIndexList.appendChild(row);
        });
      }

      async function renamePageAt(pageIndex) {
        const note = getActiveNote();
        if (!note || note.deletedAt) return;
        if (state.conflictInfo && state.conflictInfo.noteId === note.id) {
          showToast('Resuelve primero el conflicto con la otra pestaña.', 'error');
          return;
        }
        await flushPendingSave();
        const pages = parseNotePages(note.content);
        if (pageIndex < 0 || pageIndex >= pages.length) return;
        const result = await openPromptModal({
          title: 'Renombrar hoja ' + (pageIndex + 1),
          message: 'Déjalo vacío para volver al nombre automático «Hoja ' + (pageIndex + 1) + '».',
          placeholder: 'Ej.: Portada, Teoría, Ejercicios...',
          initialValue: pages[pageIndex].title || '',
          confirmText: 'Guardar nombre'
        });
        if (result === null) return;
        setPageTitleAt(note, pageIndex, result);
        note.updatedAt = new Date().toISOString();
        indexSingleNote(note);
        if (dom.pageTitleInput && pageIndex === getActivePageIndex(note)) {
          dom.pageTitleInput.value = sanitizePageTitle(result);
        }
        renderWorkspace();
        await saveNoteNow(note, false);
        showToast(sanitizePageTitle(result) ? 'Hoja renombrada' : 'Nombre restablecido', 'success');
      }

      function renderBookPageBar(note, isEditing, isTrashed) {
        if (!dom.pageBookBar || !note) return;
        const pages = parseNotePages(note.content);
        const total = pages.length;
        const current = getActivePageIndex(note);
        const activePage = pages[current] || { title: '', content: '' };
        const panelOpen = Boolean(dom.pageIndexPanel && !dom.pageIndexPanel.classList.contains('hidden'));

        if (dom.pagePrevBtn) dom.pagePrevBtn.disabled = current <= 0;
        if (dom.pageNextBtn) dom.pageNextBtn.disabled = current >= total - 1;
        if (dom.pageRenameBtn) {
          dom.pageRenameBtn.classList.toggle('hidden', isTrashed);
          dom.pageRenameBtn.disabled = isTrashed;
        }
        if (dom.pageAddBtn) {
          dom.pageAddBtn.classList.toggle('hidden', isTrashed);
          dom.pageAddBtn.disabled = isTrashed;
        }
        if (dom.pageDeleteBtn) {
          dom.pageDeleteBtn.classList.toggle('hidden', isTrashed || total <= 1);
          dom.pageDeleteBtn.disabled = isTrashed || total <= 1;
        }

        if (!dom.pageIndicatorWrap) return;
        dom.pageIndicatorWrap.innerHTML = '';

        const indexBtn = document.createElement('button');
        indexBtn.id = 'pageIndexBtn';
        indexBtn.type = 'button';
        indexBtn.className = 'page-index-btn' + (panelOpen ? ' open' : '');
        indexBtn.title = 'Ver todas las hojas';
        indexBtn.setAttribute('aria-expanded', panelOpen ? 'true' : 'false');
        indexBtn.setAttribute('aria-controls', 'pageIndexPanel');
        indexBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>';
        const nameSpan = document.createElement('span');
        nameSpan.className = 'page-index-btn-name';
        nameSpan.textContent = getPageDisplayName(activePage, current);
        const countSpan = document.createElement('span');
        countSpan.className = 'page-index-btn-count';
        countSpan.textContent = (current + 1) + '/' + total;
        indexBtn.appendChild(nameSpan);
        indexBtn.appendChild(countSpan);
        indexBtn.addEventListener('click', togglePageIndexPanel);
        dom.pageIndicatorWrap.appendChild(indexBtn);
      }

      async function goToPage(targetIndex, options) {
        const opts = options || {};
        const note = getActiveNote();
        if (!note) return;
        const pages = parseNotePages(note.content);
        const current = getActivePageIndex(note);
        const clamped = Math.max(0, Math.min(pages.length - 1, Number(targetIndex) || 0));
        if (clamped === current && !opts.force) return;
        cancelPendingScrollRestore();
        if (state.previewTimer) { clearTimeout(state.previewTimer); state.previewTimer = null; }
        await flushPendingSave();
        state.activePageIndexByNote.set(note.id, clamped);
        state.lastPageFlipDir = opts.dir || (clamped > current ? 'next' : 'prev');
        renderWorkspace();
        if (dom.editorScroll) dom.editorScroll.scrollTop = 0;
        if (opts.focusEditor && state.mode === 'edit' && !note.deletedAt) {
          focusEditorSegment(0, 0);
        }
      }

      async function addPageAfterCurrent() {
        const note = getActiveNote();
        if (!note || note.deletedAt) return;
        if (state.conflictInfo && state.conflictInfo.noteId === note.id) {
          showToast('Resuelve primero el conflicto con la otra pestaña.', 'error');
          return;
        }
        cancelPendingScrollRestore();
        if (state.previewTimer) { clearTimeout(state.previewTimer); state.previewTimer = null; }
        await flushPendingSave();
        const pages = parseNotePages(note.content);
        const current = getActivePageIndex(note);
        const insertAt = current + 1;
        pages.splice(insertAt, 0, { title: '', content: '' });
        note.content = serializeNotePages(pages);
        note.updatedAt = new Date().toISOString();
        indexSingleNote(note);
        state.activePageIndexByNote.set(note.id, insertAt);
        state.lastPageFlipDir = 'next';
        renderWorkspace();
        if (dom.editorScroll) dom.editorScroll.scrollTop = 0;
        if (state.mode === 'edit') focusEditorSegment(0, 0);
        await saveNoteNow(note, false);
        showToast('Hoja ' + (insertAt + 1) + ' añadida', 'success');
      }

      async function deletePageAt(pageIndex) {
        const note = getActiveNote();
        if (!note || note.deletedAt) return;
        if (state.conflictInfo && state.conflictInfo.noteId === note.id) {
          showToast('Resuelve primero el conflicto con la otra pestaña.', 'error');
          return;
        }
        await flushPendingSave();
        const pages = parseNotePages(note.content);
        if (pages.length <= 1) {
          showToast('La clase necesita al menos una hoja.', 'error');
          return;
        }
        const target = Math.max(0, Math.min(pages.length - 1, pageIndex));
        const activeIdx = getActivePageIndex(note);
        const pageObj = pages[target] || { title: '', content: '' };
        const pageName = getPageDisplayName(pageObj, target);
        if ((pageObj.content || '').trim().length > 0 || pageObj.title) {
          const confirmed = await openConfirmModal({
            title: 'Eliminar «' + pageName + '»',
            message: 'Se borrará el contenido de esta hoja (' + (target + 1) + ' de ' + pages.length + '). Las demás hojas se conservarán intactas.',
            confirmText: 'Eliminar hoja',
            danger: true
          });
          if (!confirmed) return;
        }
        pages.splice(target, 1);
        const nextIdx = target < activeIdx
          ? activeIdx - 1
          : Math.min(activeIdx, pages.length - 1);
        note.content = serializeNotePages(pages);
        note.updatedAt = new Date().toISOString();
        indexSingleNote(note);
        state.activePageIndexByNote.set(note.id, nextIdx);
        state.lastPageFlipDir = target === activeIdx ? (target > 0 ? 'prev' : 'next') : null;
        renderWorkspace();
        if (target === activeIdx && dom.editorScroll) dom.editorScroll.scrollTop = 0;
        await saveNoteNow(note, false);
        showToast('Hoja eliminada');
      }

      function deleteCurrentPage() {
        const note = getActiveNote();
        if (!note) return Promise.resolve();
        return deletePageAt(getActivePageIndex(note));
      }

      function renderNoteImagesStrip(note) {
        const container = dom.noteImagesStrip;
        container.innerHTML = '';
        const ids = extractImageIdsFromText(note.content).filter(function (id) {
          return state.images[id] && isSafeImageDataUrl(state.images[id].dataUrl);
        });
        if (ids.length === 0 || state.mode !== 'edit' || note.deletedAt) {
          container.classList.add('hidden'); return;
        }
        container.classList.remove('hidden');
        const header = document.createElement('div');
        header.className = 'note-images-header';
        header.textContent = ids.length === 1 ? 'Imagen en esta clase (1)' : 'Imágenes en esta clase (' + ids.length + ')';
        container.appendChild(header);

        const grid = document.createElement('div');
        grid.className = 'note-images-grid';
        ids.forEach(function (id) {
          const data = state.images[id];
          const card = document.createElement('div');
          card.className = 'note-image-thumb';
          const openBtn = document.createElement('button');
          openBtn.type = 'button'; openBtn.className = 'note-image-thumb-btn'; openBtn.title = 'Ver imagen ampliada';
          openBtn.addEventListener('click', function () { openLightbox(data.dataUrl, data.name || 'Imagen'); });
          const imgEl = document.createElement('img');
          imgEl.src = data.dataUrl; imgEl.alt = data.name || 'Imagen'; imgEl.loading = 'lazy';
          openBtn.appendChild(imgEl);
          const meta = document.createElement('div');
          meta.className = 'note-image-thumb-meta'; meta.textContent = data.name || 'imagen'; meta.title = data.name || 'imagen';
          const rmBtn = document.createElement('button');
          rmBtn.type = 'button'; rmBtn.className = 'note-image-thumb-remove'; rmBtn.textContent = '×';
          rmBtn.setAttribute('aria-label', 'Eliminar imagen ' + (data.name || ''));
          rmBtn.addEventListener('click', function () { removeImageFromActiveNote(id); });
          card.appendChild(openBtn); card.appendChild(meta); card.appendChild(rmBtn);
          grid.appendChild(card);
        });
        container.appendChild(grid);
      }

      function openLightbox(src, caption) {
        dom.lightboxImage.src = src; dom.lightboxImage.alt = caption || 'Imagen';
        dom.lightboxCaption.textContent = caption || '';
        dom.lightboxCaption.classList.toggle('hidden', !caption);
        dom.lightboxOverlay.classList.add('open');
      }
      function closeLightbox() { dom.lightboxOverlay.classList.remove('open'); dom.lightboxImage.src = ''; }

      function compressImageFile(file) {
        return new Promise(function (resolve, reject) {
          const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
          if (!file || !allowed.includes(file.type)) { reject(new Error('Formato no compatible. Usa PNG, JPG, WebP o GIF.')); return; }
          const reader = new FileReader();
          reader.onerror = function () { reject(new Error('No se pudo leer la imagen.')); };
          reader.onload = function (ev) {
            const rawUrl = String(ev.target.result || '');
            if (file.type === 'image/gif' && file.size <= MAX_RAW_GIF_BYTES && isSafeImageDataUrl(rawUrl)) { resolve(rawUrl); return; }
            const img = new Image();
            img.onerror = function () { reject(new Error('El archivo no contiene una imagen válida.')); };
            img.onload = function () {
              let w = img.naturalWidth || img.width;
              let h = img.naturalHeight || img.height;
              if (w > MAX_IMAGE_WIDTH) { h = Math.round((h * MAX_IMAGE_WIDTH) / w); w = MAX_IMAGE_WIDTH; }
              const canvas = document.createElement('canvas');
              canvas.width = w; canvas.height = h;
              const ctx = canvas.getContext('2d');
              if (!ctx) { reject(new Error('No se pudo procesar la imagen.')); return; }
              ctx.drawImage(img, 0, 0, w, h);
              let out = canvas.toDataURL('image/webp', IMAGE_QUALITY);
              if (!out.startsWith('data:image/webp;base64,')) out = canvas.toDataURL('image/jpeg', IMAGE_QUALITY);
              resolve(file.type === 'image/png' && isSafeImageDataUrl(rawUrl) && rawUrl.length < out.length ? rawUrl : out);
            };
            img.src = rawUrl;
          };
          reader.readAsDataURL(file);
        });
      }

      async function insertImageFiles(fileList) {
        const note = getActiveNote();
        if (!note || note.deletedAt) { showToast('Abre una clase activa antes de pegar una imagen', 'error'); return; }
        if (state.conflictInfo && state.conflictInfo.noteId === note.id) {
          showToast('Resuelve primero el conflicto con la otra pestaña antes de añadir imágenes.', 'error');
          return;
        }
        if (state.mode !== 'edit') setMode('edit');

        const files = Array.from(fileList || []).filter(function (f) { return f && f.type && f.type.startsWith('image/'); });
        if (files.length === 0) return;

        setSaveStatus('saving');
        let count = 0;
        for (let i = 0; i < files.length; i++) {
          let dataUrl;
          try { dataUrl = await compressImageFile(files[i]); }
          catch (err) { showToast(err.message, 'error'); continue; }

          const id = generateId('img');
          const cleanName = String(files[i].name || 'captura').replace(/\.[^.]+$/, '').replace(/[\[\]()]/g, '').trim() || 'imagen';
          const imgRec = { dataUrl: dataUrl, name: cleanName.slice(0, 60), createdAt: new Date().toISOString() };
          const imgRes = await dbPutImage(id, imgRec);
          if (!imgRes.ok) {
            showStorageAlert('No se pudo guardar la imagen: ' + imgRes.error);
            setSaveStatus('error');
            break;
          }

          state.images[id] = imgRec;
          const sel = getGlobalSelectionFromEditor();
          const currentText = getActivePageContent(note);
          const before = currentText.slice(0, sel.start);
          const after = currentText.slice(sel.end);
          const lead = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
          const trail = after.length > 0 && !after.startsWith('\n') ? '\n' : '';
          const snippet = lead + '![' + imgRec.name + '](img://' + id + ')' + trail;
          setActivePageContent(note, before + snippet + after);
          note.updatedAt = new Date().toISOString();
          indexSingleNote(note);
          rebuildInlineEditor(note, { focusAfterImageId: id });
          const saveRes = await saveNoteNow(note, false);
          if (!saveRes.ok) {
            if (saveRes.conflict) {
              state.dirtyNoteId = note.id;
              showToast('La clase cambió en otra pestaña. Tu imagen sigue en el texto; resuelve el conflicto.', 'error');
            }
            break;
          }
          count++;
        }

        if (count > 0) {
          renderNoteStats(note);
          showToast(count === 1 ? 'Imagen insertada y guardada' : count + ' imágenes insertadas', 'success');
        }
      }

      async function removeImageFromActiveNote(imgId) {
        const note = getActiveNote();
        if (!note || note.deletedAt) return;
        const confirmed = await openConfirmModal({ title: 'Eliminar imagen', message: 'Se quitará la imagen de esta clase.', confirmText: 'Eliminar', danger: true });
        if (!confirmed) return;
        const escaped = imgId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const imgRe = new RegExp('\\n?!\\[[^\\]]*\\]\\(img://' + escaped + '\\)\\n?', 'g');
        note.content = serializeNotePages(parseNotePages(note.content).map(function (page) {
          return {
            title: page.title,
            content: page.content.replace(imgRe, '\n').replace(/\n{3,}/g, '\n\n').trimEnd()
          };
        }));
        note.updatedAt = new Date().toISOString();
        indexSingleNote(note);
        await saveNoteNow(note, false);
        renderWorkspace();
        showToast('Imagen eliminada');
      }

      function replaceTextareaRangeUndoable(ta, start, end, replacement, newSelStart, newSelEnd) {
        try { ta.focus({ preventScroll: true }); }
        catch (_) { ta.focus(); }
        ta.setSelectionRange(start, end);
        let applied = false;
        try {
          if (typeof document.execCommand === 'function') {
            applied = Boolean(document.execCommand('insertText', false, replacement));
          }
        } catch (_) {
          applied = false;
        }
        if (!applied) {
          if (typeof ta.setRangeText === 'function') {
            ta.setRangeText(replacement, start, end, 'end');
          } else {
            ta.value = ta.value.slice(0, start) + replacement + ta.value.slice(end);
          }
        }
        if (typeof newSelStart === 'number' && typeof newSelEnd === 'number') {
          ta.setSelectionRange(newSelStart, newSelEnd);
        }
      }

      function applyMarkdownFormat(action) {
        const note = getActiveNote();
        if (!note || state.mode !== 'edit' || note.deletedAt) return;
        const ta = getPreferredTextEditorEl();
        if (!ta) return;
        const segIdx = Number(ta.getAttribute('data-seg-idx'));
        const s = ta.selectionStart, e = ta.selectionEnd, v = ta.value, sel = v.slice(s, e);
        let rep = '', cs = s, ce = e;
        function wrap(p, sf) { rep = p + sel + sf; cs = s + p.length; ce = cs + sel.length; }
        let replaceStart = s;
        function headingPref(p) {
          const lineStart = s === 0 ? 0 : v.lastIndexOf('\n', s - 1) + 1;
          const beforeCursor = v.slice(lineStart, s);
          if (/^[ \t]+$/.test(beforeCursor)) {
            replaceStart = lineStart;
          }
          if (sel) {
            rep = sel.split('\n').map(function (l) {
              return l.trim() ? p + l.replace(/^[ \t]+/, '') : l;
            }).join('\n');
            cs = replaceStart;
            ce = replaceStart + rep.length;
          } else {
            rep = p;
            cs = replaceStart + p.length;
            ce = cs;
          }
        }
        function pref(p) {
          if (sel) {
            rep = sel.split('\n').map(function (l) { return p + l; }).join('\n');
            cs = s;
            ce = s + rep.length;
          } else {
            rep = p;
            cs = s + p.length;
            ce = cs;
          }
        }
        switch (action) {
          case 'h1': headingPref('# '); break;
          case 'h2': headingPref('## '); break;
          case 'h3': headingPref('### '); break;
          case 'bold': wrap('**', '**'); break;
          case 'italic': wrap('*', '*'); break;
          case 'strike': wrap('~~', '~~'); break;
          case 'ol': {
            if (sel) {
              const lines = sel.split('\n');
              rep = lines.map(function (l, i) { return (i + 1) + '. ' + l; }).join('\n');
              cs = s;
              ce = s + rep.length;
            } else {
              rep = '1. ';
              cs = s + rep.length;
              ce = cs;
            }
            break;
          }
          case 'list': pref('- '); break;
          case 'task': pref('- [ ] '); break;
          case 'quote': pref('> '); break;
          case 'code': wrap('`', '`'); break;
          case 'link': {
            rep = '[' + sel + '](https://)';
            if (sel) { cs = s + sel.length + 3; ce = cs + 8; }
            else { cs = s + 1; ce = cs; }
            break;
          }
          case 'codeblock': {
            const p = (s > 0 && v[s - 1] !== '\n' ? '\n' : '') + '```\n';
            const sf = '\n```' + (e < v.length && v[e] !== '\n' ? '\n' : '');
            rep = p + sel + sf;
            cs = s + p.length;
            ce = cs + sel.length;
            break;
          }
          case 'table': {
            const lead = (s > 0 && v[s - 1] !== '\n' ? '\n\n' : '');
            const trail = (e < v.length && v[e] !== '\n' ? '\n' : '');
            const body = '| Columna 1 | Columna 2 |\n| --- | --- |\n|  |  |';
            rep = lead + body + trail;
            cs = s + lead.length + 2;
            ce = cs + 9;
            break;
          }
          default: return;
        }
        replaceTextareaRangeUndoable(ta, replaceStart, e, rep, cs, ce);
        if (state.editorSegments[segIdx]) state.editorSegments[segIdx].value = ta.value;
        state.activeEditorIndex = segIdx;
        updateHighlightBackdrop(ta);
        resizeSingleTextarea(ta);
        syncNoteContentFromSegments(note, true);
      }

      const HIGHLIGHT_COLOR_MAP = {
        amarillo: 'amarillo', yellow: 'amarillo',
        verde: 'verde', green: 'verde',
        rosa: 'rosa', pink: 'rosa',
        azul: 'azul', blue: 'azul',
        naranja: 'naranja', orange: 'naranja',
        morado: 'morado', purple: 'morado'
      };

      function applyHighlight(rawColor) {
        const color = HIGHLIGHT_COLOR_MAP[String(rawColor || '').toLowerCase()];
        if (!color) return;
        const note = getActiveNote();
        if (!note || state.mode !== 'edit' || note.deletedAt) return;
        const ta = getPreferredTextEditorEl();
        if (!ta) return;
        const segIdx = Number(ta.getAttribute('data-seg-idx'));
        const s = ta.selectionStart, e = ta.selectionEnd, v = ta.value, sel = v.slice(s, e);
        let rep = '', cs = s, ce = e;

        if (!sel) {
          ta.focus();
          showToast('Selecciona primero el texto que quieres resaltar.');
          return;
        }
        const existing = sel.match(/^==(?:(amarillo|verde|rosa|azul|naranja|morado|yellow|green|pink|blue|orange|purple):)?([\s\S]*)==$/i);
        if (existing) {
          const existingColor = HIGHLIGHT_COLOR_MAP[String(existing[1] || 'amarillo').toLowerCase()] || 'amarillo';
          const inner = existing[2];
          if (existingColor === color) {
            rep = inner;
            cs = s;
            ce = s + inner.length;
          } else {
            const prefix = '==' + color + ':';
            rep = prefix + inner + '==';
            cs = s;
            ce = s + rep.length;
          }
        } else {
          const prefix = '==' + color + ':';
          rep = prefix + sel + '==';
          cs = s;
          ce = s + rep.length;
        }

        replaceTextareaRangeUndoable(ta, s, e, rep, cs, ce);
        if (state.editorSegments[segIdx]) state.editorSegments[segIdx].value = ta.value;
        state.activeEditorIndex = segIdx;
        updateHighlightBackdrop(ta);
        resizeSingleTextarea(ta);
        syncNoteContentFromSegments(note, true);
      }

      /* =====================================================================
         14. EXPORTAR, IMPORTAR (COMBINAR O REEMPLAZAR) Y DESCARGAR .MD
         ===================================================================== */
      function downloadFile(content, filename, mimeType) {
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url; link.download = filename;
        document.body.appendChild(link); link.click(); document.body.removeChild(link);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      }

      async function exportBackupJson() {
        await flushPendingSave();
        let notesForBackup;
        let imagesForBackup = {};
        try {
          if (state.db) {
            const dbNotes = await dbGetAll(STORE_NOTES);
            const dbImages = await dbGetAll(STORE_IMAGES);
            notesForBackup = dbNotes.map(serializeNoteRecord);
            dbImages.forEach(function (im) {
              if (im && im.id && isSafeImageDataUrl(im.dataUrl)) {
                imagesForBackup[im.id] = {
                  dataUrl: im.dataUrl,
                  name: im.name || 'imagen',
                  createdAt: im.createdAt || new Date().toISOString()
                };
              }
            });
          } else {
            notesForBackup = state.notes.map(serializeNoteRecord);
            imagesForBackup = state.images;
          }
        } catch (err) {
          showStorageAlert('No se pudo leer IndexedDB para exportar la copia: ' + describeDbError(err));
          return;
        }
        const now = new Date().toISOString();
        const backup = {
          version: BACKUP_VERSION,
          exportedAt: now,
          activeNoteId: state.activeNoteId,
          notes: notesForBackup,
          images: imagesForBackup
        };
        downloadFile(JSON.stringify(backup, null, 2), 'apuntes-respaldo-' + now.slice(0, 10) + '.json', 'application/json;charset=utf-8');
        state.lastExportAt = now;
        await dbSetMeta('lastExportAt', now);
        dom.backupReminderBanner.classList.remove('visible');
        showToast('Copia de seguridad exportada', 'success');
      }

      function handleImportFile(file) {
        if (!file) return;
        const reader = new FileReader();
        reader.onerror = function () { showToast('No se pudo leer el archivo seleccionado. Nada se modificó.', 'error'); };
        reader.onload = async function (event) {
          let parsed;
          try { parsed = JSON.parse(String(event.target.result || '')); }
          catch (_) { showToast('El archivo no es un JSON válido. Tus notas siguen intactas.', 'error'); return; }

          // Validar el archivo completo ANTES de cambiar nada
          const validation = validateAndSanitizeData(parsed);
          if (!validation.ok) { showToast('Importación cancelada: ' + validation.error, 'error'); return; }

          const incoming = validation.data;
          const choice = await openModal({
            title: 'Importar copia de seguridad',
            message: 'Archivo válido: ' + incoming.notes.length + (incoming.notes.length === 1 ? ' clase' : ' clases') + '. ¿Quieres combinarlas con tus apuntes actuales o reemplazarlos por completo?',
            buttons: [
              { label: 'Cancelar', value: 'cancel', className: 'btn btn-secondary' },
              { label: 'Combinar', value: 'merge', className: 'btn btn-primary', submit: false },
              { label: 'Reemplazar', value: 'replace', className: 'btn btn-danger', submit: false }
            ]
          });
          if (choice !== 'merge' && choice !== 'replace') return;

          await flushPendingSave();

          if (choice === 'replace') {
            const res = await dbReplaceAll(incoming.notes, incoming.images, incoming.activeNoteId);
            if (!res.ok) { showStorageAlert('La importación falló (' + res.error + '). Se conservaron tus notas anteriores.'); return; }
            state.notes = []; state.noteMap.clear(); state.searchCache.clear(); state.expectedRevMap.clear();
            state.images = incoming.images;
            incoming.notes.forEach(upsertNoteInMemory);
            rebuildNoteMapAndSort();
            state.activeNoteId = incoming.activeNoteId;
            state.view = 'notes'; state.activeTag = null; state.searchQuery = ''; dom.searchInput.value = '';
            broadcastSync({ type: 'reload-all' });
            runSearchAndRenderSidebar(true);
            renderWorkspace();
            checkBackupReminder();
            showToast('Apuntes reemplazados correctamente', 'success');
          } else {
            // Modo COMBINAR: omite idénticas, guarda como copia las que tienen mismo id pero distinto contenido/título/etiquetas
            const existingNotesMap = new Map();
            const existingImages = Object.assign({}, state.images);
            if (state.db) {
              try {
                const dbNotes = await dbGetAll(STORE_NOTES);
                const dbImages = await dbGetAll(STORE_IMAGES);
                dbNotes.forEach(function (n) { existingNotesMap.set(n.id, n); });
                dbImages.forEach(function (im) {
                  if (im && im.id && isSafeImageDataUrl(im.dataUrl)) {
                    existingImages[im.id] = { dataUrl: im.dataUrl, name: im.name || 'imagen', createdAt: im.createdAt || new Date().toISOString() };
                  }
                });
              } catch (err) {
                showStorageAlert('No se pudo leer IndexedDB para combinar las notas: ' + describeDbError(err));
                return;
              }
            } else {
              state.noteMap.forEach(function (n, id) { existingNotesMap.set(id, n); });
            }

            const imgIdRemap = new Map();
            const mergedImages = [];
            const pendingImages = Object.assign({}, existingImages);
            Object.keys(incoming.images).forEach(function (oldImgId) {
              const incImg = incoming.images[oldImgId];
              let targetId = oldImgId;
              if (pendingImages[oldImgId] && pendingImages[oldImgId].dataUrl !== incImg.dataUrl) {
                targetId = generateId('img');
                imgIdRemap.set(oldImgId, targetId);
              }
              if (!pendingImages[targetId]) {
                pendingImages[targetId] = incImg;
                mergedImages.push({ id: targetId, data: incImg });
              }
            });

            function haveSameTags(a, b) {
              const listA = Array.isArray(a) ? a.slice().sort() : [];
              const listB = Array.isArray(b) ? b.slice().sort() : [];
              if (listA.length !== listB.length) return false;
              for (let i = 0; i < listA.length; i++) {
                if (listA[i] !== listB[i]) return false;
              }
              return true;
            }

            const notesToInsert = [];
            const usedIds = new Set(existingNotesMap.keys());
            let skippedCount = 0;

            incoming.notes.forEach(function (n) {
              const copy = serializeNoteRecord(n);
              imgIdRemap.forEach(function (newId, oldId) {
                const escaped = oldId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                copy.content = copy.content.replace(new RegExp('img://' + escaped + '(?=[)\\s])', 'g'), 'img://' + newId);
              });

              const existing = existingNotesMap.get(copy.id);
              if (existing) {
                const isIdentical =
                  copy.title === (existing.title || '') &&
                  copy.content === (existing.content || '') &&
                  haveSameTags(copy.tags, existing.tags);
                if (isIdentical) {
                  skippedCount++;
                  return;
                }
                let newId = generateId('clase');
                while (usedIds.has(newId)) newId = generateId('clase');
                copy.id = newId;
                copy.title = (copy.title || 'Sin título') + ' (copia)';
              }

              usedIds.add(copy.id);
              notesToInsert.push(copy);
            });

            const referencedByInserted = new Set();
            notesToInsert.forEach(function (n) {
              extractImageIdsFromText(n.content).forEach(function (id) { referencedByInserted.add(id); });
            });
            const imagesToSave = mergedImages.filter(function (entry) { return referencedByInserted.has(entry.id); });

            for (let i = 0; i < imagesToSave.length; i++) {
              const imRes = await dbPutImage(imagesToSave[i].id, imagesToSave[i].data);
              if (!imRes.ok) { showStorageAlert('Error al importar imagen: ' + imRes.error); return; }
              state.images[imagesToSave[i].id] = imagesToSave[i].data;
            }
            if (notesToInsert.length > 0) {
              const batchRes = await dbPutNotesBatch(notesToInsert);
              if (!batchRes.ok) { showStorageAlert('Error al combinar notas: ' + batchRes.error); return; }
              notesToInsert.forEach(upsertNoteInMemory);
              rebuildNoteMapAndSort();
              broadcastSync({ type: 'reload-all' });
              runSearchAndRenderSidebar(true);
              renderWorkspace();
            }
            checkBackupReminder();
            const addedCount = notesToInsert.length;
            showToast(
              'Combinación completada: ' + addedCount + (addedCount === 1 ? ' agregada' : ' agregadas') +
              ' y ' + skippedCount + (skippedCount === 1 ? ' omitida' : ' omitidas'),
              'success'
            );
          }
        };
        reader.readAsText(file, 'utf-8');
      }

      async function downloadActiveNoteAsMd() {
        const note = getActiveNote();
        if (!note) return;
        await flushPendingSave();
        const pages = parseNotePages(note.content);
        const joinedForExport = pages.length > 1
          ? pages.map(function (p) { return p.title ? '**' + p.title + '**\n\n' + p.content : p.content; }).join('\n\n---\n\n')
          : (pages[0].title ? '**' + pages[0].title + '**\n\n' + pages[0].content : pages[0].content);
        const portable = String(joinedForExport || '').replace(/!\[([^\]]*)\]\(img:\/\/([a-zA-Z0-9_-]+)\)/g, function (m, alt, id) {
          const im = state.images[id];
          return im && isSafeImageDataUrl(im.dataUrl) ? '![' + alt + '](' + im.dataUrl + ')' : m;
        });
        const parts = ['# ' + (note.title || 'Sin título')];
        if (note.tags.length > 0) parts.push('Etiquetas: ' + note.tags.map(function (t) { return '#' + t; }).join(' '));
        parts.push('', portable);
        const filename = slugifyFilename(note.title, 'clase') + '.md';
        downloadFile(parts.join('\n'), filename, 'text/markdown;charset=utf-8');
        showToast('Descargada como ' + filename, 'success');
      }

      /* =====================================================================
         15. CONTROLES, BARRA LATERAL Y EVENTOS
         ===================================================================== */
      function openMobileSidebar() { state.mobileSidebarOpen = true; dom.appShell.classList.add('mobile-sidebar-open'); }
      function closeMobileSidebar() { state.mobileSidebarOpen = false; dom.appShell.classList.remove('mobile-sidebar-open'); }
      function toggleSidebarCollapse() {
        if (isMobile()) { state.mobileSidebarOpen ? closeMobileSidebar() : openMobileSidebar(); return; }
        state.sidebarCollapsed = !state.sidebarCollapsed;
        dom.appShell.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
      }

      function getStickyToolbarHeight() {
        if (state.mode !== 'edit' || !dom.mdToolbar || dom.mdToolbar.classList.contains('hidden')) return 0;
        const rect = dom.mdToolbar.getBoundingClientRect();
        return Math.max(0, Math.round(rect.height || 0));
      }

      function computeSegmentLineRanges(segments) {
        const ranges = [];
        let cursor = 0;
        for (let i = 0; i < (segments || []).length; i++) {
          const seg = segments[i];
          const emitted = !(seg.type === 'text' && seg.virtual && seg.value === '');
          if (!emitted) {
            ranges.push({ idx: i, type: seg.type, start: cursor, end: cursor, lineCount: 0, emitted: false });
            continue;
          }
          const lineCount = String(seg.value || '').split('\n').length;
          ranges.push({ idx: i, type: seg.type, start: cursor, end: cursor + lineCount - 1, lineCount: lineCount, emitted: true });
          cursor += lineCount;
        }
        return ranges;
      }

      function getTextareaLineCharOffset(value, targetLineInSeg) {
        const str = String(value || '');
        const lines = str.split('\n');
        const clamped = Math.max(0, Math.min(Math.floor(Number(targetLineInSeg) || 0), Math.max(0, lines.length - 1)));
        let offset = 0;
        for (let i = 0; i < clamped; i++) offset += lines[i].length + 1;
        return offset;
      }

      function measureTextareaOffsetY(ta, charOffset) {
        if (!ta) return null;
        const val = String(ta.value || '');
        const clamped = Math.max(0, Math.min(val.length, Number(charOffset) || 0));
        if (typeof window.getComputedStyle !== 'function' || !document.body) {
          const totalLines = Math.max(1, val.split('\n').length);
          const lineIdx = val.slice(0, clamped).split('\n').length - 1;
          return (lineIdx / totalLines) * Math.max(1, ta.offsetHeight || ta.scrollHeight || 0);
        }
        let mirror = null;
        try {
          const cs = window.getComputedStyle(ta);
          mirror = document.createElement('div');
          mirror.setAttribute('aria-hidden', 'true');
          const props = [
            'boxSizing', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle',
            'letterSpacing', 'lineHeight', 'textTransform', 'wordSpacing', 'textIndent',
            'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
            'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
            'tabSize'
          ];
          mirror.style.position = 'fixed';
          mirror.style.top = '-9999px';
          mirror.style.left = '-9999px';
          mirror.style.visibility = 'hidden';
          mirror.style.pointerEvents = 'none';
          mirror.style.whiteSpace = 'pre-wrap';
          mirror.style.overflowWrap = 'break-word';
          mirror.style.wordBreak = 'break-word';
          mirror.style.width = (ta.clientWidth || ta.getBoundingClientRect().width || 600) + 'px';
          props.forEach(function (p) {
            if (cs[p] !== undefined) mirror.style[p] = cs[p];
          });
          mirror.appendChild(document.createTextNode(val.slice(0, clamped)));
          const marker = document.createElement('span');
          marker.textContent = '\u200b';
          mirror.appendChild(marker);
          document.body.appendChild(mirror);
          const mirrorRect = mirror.getBoundingClientRect();
          const markerRect = marker.getBoundingClientRect();
          return Math.max(0, markerRect.top - mirrorRect.top);
        } catch (_) {
          const totalLines = Math.max(1, val.split('\n').length);
          const lineIdx = val.slice(0, clamped).split('\n').length - 1;
          return (lineIdx / totalLines) * Math.max(1, ta.offsetHeight || ta.scrollHeight || 0);
        } finally {
          if (mirror && mirror.parentNode) mirror.parentNode.removeChild(mirror);
        }
      }

      function estimateLineFromTextareaY(ta, relY, segStart, segEnd) {
        const lineCount = Math.max(1, segEnd - segStart + 1);
        const h = Math.max(1, (ta.getBoundingClientRect && ta.getBoundingClientRect().height) || ta.offsetHeight || 1);
        const frac = Math.min(1, Math.max(0, relY / h));
        if (lineCount <= 1) return segStart + frac;
        const lines = String(ta.value || '').split('\n');
        let lo = 0, hi = lineCount - 1;
        while (lo < hi) {
          const mid = Math.floor((lo + hi + 1) / 2);
          const midOffset = getTextareaLineCharOffset(ta.value, mid);
          const midY = measureTextareaOffsetY(ta, midOffset);
          if (midY !== null && midY <= relY) lo = mid;
          else hi = mid - 1;
        }
        const yLo = measureTextareaOffsetY(ta, getTextareaLineCharOffset(ta.value, lo));
        const nextY = lo + 1 < lines.length
          ? measureTextareaOffsetY(ta, getTextareaLineCharOffset(ta.value, lo + 1))
          : h;
        if (yLo !== null && nextY !== null && nextY > yLo) {
          const intra = Math.min(0.99, Math.max(0, (relY - yLo) / (nextY - yLo)));
          return segStart + lo + intra;
        }
        return segStart + frac * lineCount;
      }

      function getPreviewBlockElements() {
        if (!dom.noteContentPreview || typeof dom.noteContentPreview.querySelectorAll !== 'function') return [];
        return Array.from(dom.noteContentPreview.children || []).filter(function (el) {
          return el && typeof el.getAttribute === 'function' && el.getAttribute('data-src-start') !== null;
        });
      }

      function getEditorContentTopOffset(scroller, bodyEl) {
        if (!scroller || !bodyEl) return 0;
        return bodyEl.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
      }

      function cancelPendingScrollRestore() {
        state.scrollRestoreToken++;
      }

      function captureEditorScrollPosition() {
        const scroller = dom.editorScroll;
        if (!scroller) return { mode: 'top', ratio: 0, line: 0, viewportOffset: 0, scrollTop: 0 };
        const scrollTop = scroller.scrollTop;
        const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        const scrollerRect = scroller.getBoundingClientRect();
        const toolbarH = getStickyToolbarHeight();
        const readableTop = scrollerRect.top + toolbarH;
        const anchorY = readableTop + 12;

        // Si estamos en modo edición y el cursor está enfocado y visible, usamos su línea exacta
        if (state.mode === 'edit') {
          const active = document.activeElement;
          const ranges = computeSegmentLineRanges(state.editorSegments);
          if (active && dom.noteEditorBlocks && dom.noteEditorBlocks.contains(active) && active.hasAttribute('data-seg-idx')) {
            const segIdx = Number(active.getAttribute('data-seg-idx'));
            const range = ranges[segIdx];
            if (range && range.emitted) {
              const selStart = active.selectionStart || 0;
              const selEnd = active.selectionEnd || 0;
              const beforeLines = String(active.value || '').slice(0, selStart).split('\n').length - 1;
              const cursorLine = range.start + beforeLines;
              state.lastEditCursor = {
                noteId: state.activeNoteId,
                segIdx: segIdx,
                selStart: selStart,
                selEnd: selEnd,
                line: cursorLine
              };
              const taRect = active.getBoundingClientRect();
              const caretRelY = measureTextareaOffsetY(active, selStart);
              if (caretRelY !== null) {
                const caretScreenY = taRect.top + caretRelY;
                if (caretScreenY >= readableTop - 8 && caretScreenY <= scrollerRect.bottom - 12) {
                  return {
                    mode: 'line',
                    line: cursorLine,
                    viewportOffset: Math.max(0, caretScreenY - readableTop),
                    ratio: maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0,
                    scrollTop: scrollTop
                  };
                }
              }
            }
          }

          if (scrollTop <= 2) return { mode: 'top', ratio: 0, line: 0, viewportOffset: 0, scrollTop: 0 };
          if (maxScroll > 0 && maxScroll - scrollTop <= 2) {
            return { mode: 'bottom', ratio: 1, line: Infinity, viewportOffset: 0, scrollTop: scrollTop };
          }

          const bodyTop = getEditorContentTopOffset(scroller, dom.noteEditorBlocks);
          if (scrollTop + toolbarH < bodyTop) {
            return { mode: 'header', ratio: 0, line: 0, viewportOffset: 0, scrollTop: scrollTop };
          }

          for (let i = 0; i < ranges.length; i++) {
            const range = ranges[i];
            if (!range.emitted) continue;
            const segEl = getEditorInputElByIndex(range.idx);
            if (!segEl) continue;
            const boxEl = range.type === 'image-line' && segEl.closest ? (segEl.closest('.editor-image-block') || segEl) : segEl;
            const rect = boxEl.getBoundingClientRect();
            if (rect.bottom <= anchorY) continue;
            if (range.type === 'image-line') {
              const frac = Math.min(1, Math.max(0, (anchorY - rect.top) / Math.max(1, rect.height)));
              return {
                mode: 'line',
                line: range.start + frac,
                viewportOffset: rect.top >= readableTop ? rect.top - readableTop : 12,
                ratio: maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0,
                scrollTop: scrollTop
              };
            }
            const line = rect.top >= readableTop
              ? range.start
              : estimateLineFromTextareaY(segEl, anchorY - rect.top, range.start, range.end);
            return {
              mode: 'line',
              line: line,
              viewportOffset: rect.top >= readableTop ? rect.top - readableTop : 12,
              ratio: maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0,
              scrollTop: scrollTop
            };
          }
        } else {
          if (scrollTop <= 2) return { mode: 'top', ratio: 0, line: 0, viewportOffset: 0, scrollTop: 0 };
          if (maxScroll > 0 && maxScroll - scrollTop <= 2) {
            return { mode: 'bottom', ratio: 1, line: Infinity, viewportOffset: 0, scrollTop: scrollTop };
          }

          const bodyTop = getEditorContentTopOffset(scroller, dom.noteContentPreview);
          if (scrollTop < bodyTop) {
            return { mode: 'header', ratio: 0, line: 0, viewportOffset: 0, scrollTop: scrollTop };
          }

          const blocks = getPreviewBlockElements();
          for (let i = 0; i < blocks.length; i++) {
            const el = blocks[i];
            const rect = el.getBoundingClientRect();
            if (rect.bottom <= anchorY) continue;
            const s = Number(el.getAttribute('data-src-start')) || 0;
            const e = Number(el.getAttribute('data-src-end'));
            const endLine = Number.isFinite(e) ? Math.max(s, e) : s;
            if (rect.top >= readableTop) {
              return {
                mode: 'line',
                line: s,
                viewportOffset: rect.top - readableTop,
                ratio: maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0,
                scrollTop: scrollTop
              };
            }
            const frac = Math.min(1, Math.max(0, (anchorY - rect.top) / Math.max(1, rect.height)));
            return {
              mode: 'line',
              line: s + frac * (endLine - s + 1),
              viewportOffset: 12,
              ratio: maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0,
              scrollTop: scrollTop
            };
          }
        }

        const bodyEl = state.mode === 'edit' ? dom.noteEditorBlocks : dom.noteContentPreview;
        const bodyHeight = bodyEl ? bodyEl.offsetHeight : 0;
        const bodyTop = getEditorContentTopOffset(scroller, bodyEl);
        const visibleTopInBody = Math.max(0, scrollTop - bodyTop);
        const ratio = bodyHeight > 0
          ? Math.min(1, Math.max(0, visibleTopInBody / Math.max(1, bodyHeight)))
          : (maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0);
        return { mode: 'body', ratio: ratio, line: 0, viewportOffset: 12, scrollTop: scrollTop };
      }

      function computeTargetScrollTopForLine(scroller, snapshot) {
        const scrollerRect = scroller.getBoundingClientRect();
        const toolbarH = getStickyToolbarHeight();
        const targetOffset = Math.max(0, Number(snapshot.viewportOffset) || 0);
        const targetLine = Math.max(0, Number(snapshot.line) || 0);

        if (state.mode === 'preview') {
          const blocks = getPreviewBlockElements();
          if (blocks.length === 0) return null;
          let matched = null;
          let nextAfter = null;
          for (let i = 0; i < blocks.length; i++) {
            const el = blocks[i];
            const s = Number(el.getAttribute('data-src-start')) || 0;
            const e = Number(el.getAttribute('data-src-end'));
            const endLine = Number.isFinite(e) ? Math.max(s, e) : s;
            if (targetLine >= s && targetLine < endLine + 1) {
              matched = { el: el, start: s, end: endLine };
              break;
            }
            if (s > targetLine && !nextAfter) {
              nextAfter = { el: el, start: s, end: endLine };
            }
          }
          if (!matched) {
            matched = nextAfter || (function () {
              const last = blocks[blocks.length - 1];
              const s = Number(last.getAttribute('data-src-start')) || 0;
              const e = Number(last.getAttribute('data-src-end'));
              return { el: last, start: s, end: Number.isFinite(e) ? Math.max(s, e) : s };
            })();
          }
          const rect = matched.el.getBoundingClientRect();
          const elTopInScroller = rect.top - scrollerRect.top + scroller.scrollTop;
          const frac = Math.min(1, Math.max(0, (targetLine - matched.start) / Math.max(1, matched.end - matched.start + 1)));
          return elTopInScroller + frac * rect.height - toolbarH - targetOffset;
        }

        // Modo edición
        const ranges = computeSegmentLineRanges(state.editorSegments).filter(function (r) { return r.emitted; });
        if (ranges.length === 0) return null;
        let range = ranges.find(function (r) { return targetLine >= r.start && targetLine < r.end + 1; });
        if (!range) {
          range = ranges.find(function (r) { return r.start > targetLine; }) || ranges[ranges.length - 1];
        }
        const segEl = getEditorInputElByIndex(range.idx);
        if (!segEl) return null;
        const boxEl = range.type === 'image-line' && segEl.closest ? (segEl.closest('.editor-image-block') || segEl) : segEl;
        const rect = boxEl.getBoundingClientRect();
        const elTopInScroller = rect.top - scrollerRect.top + scroller.scrollTop;
        if (range.type === 'image-line') {
          const frac = Math.min(1, Math.max(0, targetLine - range.start));
          return elTopInScroller + frac * rect.height - toolbarH - targetOffset;
        }
        const lineInSeg = Math.max(0, Math.min(Math.max(0, range.lineCount - 1), Math.floor(targetLine - range.start)));
        const intra = Math.max(0, Math.min(0.99, (targetLine - range.start) - lineInSeg));
        const y0 = measureTextareaOffsetY(segEl, getTextareaLineCharOffset(segEl.value, lineInSeg));
        const y1 = lineInSeg + 1 < range.lineCount
          ? measureTextareaOffsetY(segEl, getTextareaLineCharOffset(segEl.value, lineInSeg + 1))
          : rect.height;
        const innerY = (y0 !== null && y1 !== null && y1 >= y0)
          ? y0 + intra * (y1 - y0)
          : Math.min(1, Math.max(0, (targetLine - range.start) / Math.max(1, range.lineCount))) * rect.height;
        return elTopInScroller + innerY - toolbarH - targetOffset;
      }

      function focusEditorAtAnchor(snapshot) {
        if (!getActiveNote()) return;
        const ranges = computeSegmentLineRanges(state.editorSegments).filter(function (r) { return r.emitted; });
        const last = state.lastEditCursor;
        const canRestorePrev = last &&
          last.noteId === state.activeNoteId &&
          snapshot &&
          (snapshot.mode === 'line'
            ? Math.abs(snapshot.line - last.line) <= 3
            : (snapshot.mode === 'top' && last.line <= 3));

        if (canRestorePrev) {
          const prevEl = getEditorInputElByIndex(last.segIdx);
          if (prevEl && prevEl.classList && prevEl.classList.contains('editor-segment-textarea')) {
            state.activeEditorIndex = last.segIdx;
            const len = String(prevEl.value || '').length;
            try { prevEl.setSelectionRange(Math.min(last.selStart, len), Math.min(last.selEnd, len)); } catch (_) {}
            try { prevEl.focus({ preventScroll: true }); } catch (_) { prevEl.focus(); }
            return;
          }
        }

        if (snapshot && snapshot.mode === 'line' && ranges.length > 0) {
          const targetLine = Math.max(0, Number(snapshot.line) || 0);
          let range = ranges.find(function (r) { return targetLine >= r.start && targetLine < r.end + 1; });
          if (!range) range = ranges.find(function (r) { return r.start > targetLine; }) || ranges[ranges.length - 1];
          if (range && range.type !== 'text') {
            range = ranges.find(function (r) { return r.type === 'text' && r.start >= range.start; }) ||
              ranges.slice().reverse().find(function (r) { return r.type === 'text'; }) ||
              range;
          }
          const el = range ? getEditorInputElByIndex(range.idx) : null;
          if (el) {
            state.activeEditorIndex = range.idx;
            if (el.classList && el.classList.contains('editor-segment-textarea')) {
              const offset = getTextareaLineCharOffset(el.value, Math.max(0, Math.floor(targetLine - range.start)));
              try { el.setSelectionRange(offset, offset); } catch (_) {}
            }
            try { el.focus({ preventScroll: true }); } catch (_) { el.focus(); }
            return;
          }
        }

        const fallbackEl = getPreferredTextEditorEl();
        if (fallbackEl) {
          try { fallbackEl.focus({ preventScroll: true }); }
          catch (_) { fallbackEl.focus(); }
        }
      }

      function restoreEditorScrollPosition(snapshot) {
        const scroller = dom.editorScroll;
        if (!scroller || !snapshot) return;
        const token = ++state.scrollRestoreToken;

        function apply() {
          if (token !== state.scrollRestoreToken) return;
          const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
          if (snapshot.mode === 'top') { scroller.scrollTop = 0; return; }
          if (snapshot.mode === 'bottom') { scroller.scrollTop = maxScroll; return; }
          if (snapshot.mode === 'header') {
            scroller.scrollTop = Math.min(maxScroll, Math.max(0, snapshot.scrollTop));
            return;
          }
          if (snapshot.mode === 'line') {
            const lineTarget = computeTargetScrollTopForLine(scroller, snapshot);
            if (lineTarget !== null && Number.isFinite(lineTarget)) {
              scroller.scrollTop = Math.min(maxScroll, Math.max(0, lineTarget));
              return;
            }
          }
          const bodyEl = state.mode === 'edit' ? dom.noteEditorBlocks : dom.noteContentPreview;
          const bodyHeight = bodyEl ? bodyEl.offsetHeight : 0;
          const bodyTop = getEditorContentTopOffset(scroller, bodyEl);
          if (bodyHeight > 0) {
            const target = bodyTop + snapshot.ratio * bodyHeight;
            scroller.scrollTop = Math.min(maxScroll, Math.max(0, target));
          } else {
            scroller.scrollTop = Math.min(maxScroll, Math.max(0, snapshot.ratio * maxScroll));
          }
        }

        apply();
        requestAnimationFrame(apply);

        const bodyEl = state.mode === 'edit' ? dom.noteEditorBlocks : dom.noteContentPreview;
        if (bodyEl && typeof bodyEl.querySelectorAll === 'function') {
          const imgs = bodyEl.querySelectorAll('img');
          imgs.forEach(function (img) {
            if (img && !img.complete) {
              const onImgSettled = function () {
                if (token !== state.scrollRestoreToken) return;
                apply();
              };
              img.addEventListener('load', onImgSettled, { once: true });
              img.addEventListener('error', onImgSettled, { once: true });
            }
          });
        }
      }

      async function setMode(mode) {
        if (state.mode === mode) return;
        if (mode === 'edit' && getActiveNote() && getActiveNote().deletedAt) return;
        if (state.previewTimer) { clearTimeout(state.previewTimer); state.previewTimer = null; }
        cancelPendingScrollRestore();
        const scrollSnapshot = captureEditorScrollPosition();
        await flushPendingSave();
        state.mode = mode;
        renderWorkspace();
        if (mode === 'edit' && getActiveNote()) {
          focusEditorAtAnchor(scrollSnapshot);
        }
        restoreEditorScrollPosition(scrollSnapshot);
      }

      /* =====================================================================
         15b. SISTEMA DE ATAJOS DE TECLADO (Fuente única de verdad)
         ===================================================================== */
      function getShortcutDisplay(def, useMac) {
        return (useMac && def.macCombo) ? def.macCombo : def.combo;
      }

      function isTextInputFocused(el) {
        if (!el) return false;
        if (el.isContentEditable) return true;
        const tag = el.tagName ? el.tagName.toUpperCase() : '';
        if (tag === 'TEXTAREA') return true;
        if (tag === 'INPUT') {
          const type = (el.type || 'text').toLowerCase();
          return !['button', 'checkbox', 'radio', 'submit', 'reset', 'file', 'color', 'range'].includes(type);
        }
        return false;
      }

      function triggerImagePicker() {
        const note = getActiveNote();
        if (!note || state.mode !== 'edit' || note.deletedAt) return;
        dom.insertImageInput.value = '';
        dom.insertImageInput.click();
      }

      async function focusTitleForEdit() {
        const note = getActiveNote();
        if (!note || note.deletedAt) return;
        if (state.mode !== 'edit') await setMode('edit');
        dom.noteTitleInput.focus();
        dom.noteTitleInput.select();
      }

      async function focusTagInput() {
        const note = getActiveNote();
        if (!note || note.deletedAt) return;
        if (state.mode !== 'edit') await setMode('edit');
        const input = dom.noteTagsContainer.querySelector('.tag-add-input');
        if (input) {
          input.scrollIntoView({ block: 'nearest' });
          input.focus();
        }
      }

      async function navigateAdjacentNote(delta) {
        const list = state.filteredNotes;
        if (!list || list.length === 0) return;
        const currentIdx = list.findIndex(function (n) { return n.id === state.activeNoteId; });
        let nextIdx;
        if (currentIdx === -1) nextIdx = delta > 0 ? 0 : list.length - 1;
        else nextIdx = Math.max(0, Math.min(list.length - 1, currentIdx + delta));
        const nextNote = list[nextIdx];
        if (!nextNote || nextNote.id === state.activeNoteId) return;
        if (nextIdx >= state.visibleCount) {
          while (state.visibleCount <= nextIdx && state.visibleCount < list.length) {
            appendNextNoteBatch();
          }
        }
        await selectNote(nextNote.id);
        const row = Array.from(dom.noteList.querySelectorAll('.note-row')).find(function (el) { return el.dataset.noteId === nextNote.id; });
        if (row) row.scrollIntoView({ block: 'nearest' });
      }

      async function toggleToc() {
        const note = getActiveNote();
        if (!note) return;
        if (state.mode !== 'preview') {
          state.tocOpen = true;
          await setMode('preview');
          if (dom.noteToc.classList.contains('hidden')) {
            showToast('Esta clase aún no tiene títulos (H1–H3) para la tabla de contenido.');
          } else {
            dom.noteToc.scrollIntoView({ block: 'nearest' });
          }
          return;
        }
        if (dom.noteToc.classList.contains('hidden')) {
          showToast('Esta clase aún no tiene títulos (H1–H3) para la tabla de contenido.');
          return;
        }
        state.tocOpen = !state.tocOpen;
        dom.noteToc.classList.toggle('open', state.tocOpen);
        const btn = dom.noteToc.querySelector('.note-toc-toggle');
        if (btn) btn.setAttribute('aria-expanded', state.tocOpen ? 'true' : 'false');
        if (state.tocOpen) dom.noteToc.scrollIntoView({ block: 'nearest' });
      }

      function focusSearchBox() {
        if (isMobile()) openMobileSidebar();
        else if (state.sidebarCollapsed) {
          state.sidebarCollapsed = false;
          dom.appShell.classList.remove('sidebar-collapsed');
        }
        dom.searchInput.focus();
        dom.searchInput.select();
      }

      function hasEditorKey(e, ctx) {
        return ctx.inEditor && Boolean(ctx.activeNote && !ctx.activeNote.deletedAt && state.mode === 'edit');
      }

      const SHORTCUTS = [
        // --- GENERALES ---
        {
          id: 'new-note',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Nueva clase',
          description: 'Abre el cuadro para crear una clase nueva.',
          combo: 'Alt+N',
          scope: 'global',
          tooltipEl: function () { return dom.newNoteBtn; },
          tooltipBase: 'Nueva clase',
          match: function (e, ctx) { return e.altKey && !e.shiftKey && !ctx.mod && e.code === 'KeyN'; },
          run: function () { createNote(); }
        },
        {
          id: 'edit-title',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Editar el título',
          description: 'Pasa al campo del título de la clase actual y lo selecciona.',
          combo: 'F2',
          scope: 'global',
          tooltipEl: function () { return dom.noteTitleInput; },
          tooltipBase: 'Nombre de la clase',
          match: function (e, ctx) { return !e.altKey && !e.shiftKey && !ctx.mod && (e.code === 'F2' || e.key === 'F2'); },
          run: function () { focusTitleForEdit(); }
        },
        {
          id: 'prev-note',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Clase anterior',
          description: 'Selecciona la clase anterior en la lista visible.',
          combo: 'Alt+↑',
          scope: 'global',
          match: function (e, ctx) { return e.altKey && !e.shiftKey && !ctx.mod && e.code === 'ArrowUp'; },
          run: function () { navigateAdjacentNote(-1); }
        },
        {
          id: 'next-note',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Clase siguiente',
          description: 'Selecciona la clase siguiente en la lista visible.',
          combo: 'Alt+↓',
          scope: 'global',
          match: function (e, ctx) { return e.altKey && !e.shiftKey && !ctx.mod && e.code === 'ArrowDown'; },
          run: function () { navigateAdjacentNote(1); }
        },
        {
          id: 'prev-page',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Hoja anterior',
          description: 'Pasa a la hoja anterior dentro de la clase actual.',
          combo: 'Alt+Shift+←',
          scope: 'global',
          tooltipEl: function () { return dom.pagePrevBtn; },
          tooltipBase: 'Hoja anterior',
          match: function (e, ctx) { return e.altKey && e.shiftKey && !ctx.mod && e.code === 'ArrowLeft'; },
          run: function () {
            const note = getActiveNote();
            if (note) goToPage(getActivePageIndex(note) - 1, { dir: 'prev' });
          }
        },
        {
          id: 'next-page',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Hoja siguiente',
          description: 'Pasa a la hoja siguiente dentro de la clase actual.',
          combo: 'Alt+Shift+→',
          scope: 'global',
          tooltipEl: function () { return dom.pageNextBtn; },
          tooltipBase: 'Hoja siguiente',
          match: function (e, ctx) { return e.altKey && e.shiftKey && !ctx.mod && e.code === 'ArrowRight'; },
          run: function () {
            const note = getActiveNote();
            if (note) goToPage(getActivePageIndex(note) + 1, { dir: 'next' });
          }
        },
        {
          id: 'add-page',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Nueva hoja',
          description: 'Agrega una hoja en blanco justo después de la hoja actual.',
          combo: 'Alt+Shift+N',
          scope: 'global',
          tooltipEl: function () { return dom.pageAddBtn; },
          tooltipBase: 'Agregar hoja nueva',
          match: function (e, ctx) { return e.altKey && e.shiftKey && !ctx.mod && e.code === 'KeyN'; },
          run: function () { addPageAfterCurrent(); }
        },
        {
          id: 'trash-note',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Mover clase a la papelera',
          description: 'Pide confirmación antes de enviar la clase actual a la papelera.',
          combo: 'Alt+Shift+Supr',
          scope: 'global',
          match: function (e, ctx) { return e.altKey && e.shiftKey && !ctx.mod && e.code === 'Delete'; },
          run: function () {
            const note = getActiveNote();
            if (note && !note.deletedAt) moveNoteToTrash(note.id);
          }
        },
        {
          id: 'add-tag',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Añadir etiqueta',
          description: 'Enfoca el campo para escribir una nueva etiqueta en la clase actual.',
          combo: 'Alt+Shift+E',
          scope: 'global',
          match: function (e, ctx) { return e.altKey && e.shiftKey && !ctx.mod && e.code === 'KeyE'; },
          run: function () { focusTagInput(); }
        },
        {
          id: 'search',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Buscar clases',
          description: 'Abre la barra lateral si está oculta y selecciona el buscador.',
          combo: 'Ctrl+K',
          macCombo: 'Cmd+K',
          existing: true,
          scope: 'global',
          tooltipEl: function () { return dom.searchInput; },
          tooltipBase: 'Buscar clases',
          match: function (e, ctx) { return ctx.mod && !e.altKey && !e.shiftKey && (e.code === 'KeyK' || ctx.key === 'k'); },
          run: function () { focusSearchBox(); }
        },
        {
          id: 'toggle-mode',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Editar / Vista previa',
          description: 'Alterna entre editar el texto y ver la vista previa en la misma zona de la página.',
          combo: 'Ctrl+E',
          macCombo: 'Cmd+E',
          existing: true,
          scope: 'global',
          tooltipEl: function () { return [dom.editModeBtn, dom.previewModeBtn]; },
          tooltipBase: ['Editar', 'Vista previa'],
          match: function (e, ctx) {
            return Boolean(ctx.activeNote && !ctx.activeNote.deletedAt) && ctx.mod && !e.altKey && !e.shiftKey && (e.code === 'KeyE' || ctx.key === 'e');
          },
          run: function () { setMode(state.mode === 'edit' ? 'preview' : 'edit'); }
        },
        {
          id: 'toggle-sidebar',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Mostrar u ocultar barra lateral',
          description: 'Contrae o expande el panel izquierdo con tus clases y etiquetas.',
          combo: 'Alt+B',
          scope: 'global',
          tooltipEl: function () { return [dom.collapseSidebarBtn, dom.openSidebarBtn]; },
          tooltipBase: ['Ocultar barra lateral', 'Mostrar barra lateral'],
          match: function (e, ctx) { return e.altKey && !e.shiftKey && !ctx.mod && e.code === 'KeyB'; },
          run: function () { toggleSidebarCollapse(); }
        },
        {
          id: 'toggle-toc',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Tabla de contenido',
          description: 'Abre o cierra el índice de títulos (H1–H3) de la clase en Vista previa.',
          combo: 'Alt+I',
          scope: 'global',
          match: function (e, ctx) { return e.altKey && !e.shiftKey && !ctx.mod && e.code === 'KeyI'; },
          run: function () { toggleToc(); }
        },
        {
          id: 'toggle-theme',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Cambiar tema claro/oscuro',
          description: 'Alterna entre el aspecto oscuro y el claro.',
          combo: 'Alt+L',
          scope: 'global',
          match: function (e, ctx) { return e.altKey && !e.shiftKey && !ctx.mod && e.code === 'KeyL'; },
          run: function () { toggleTheme(); }
        },
        {
          id: 'save-now',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Guardar ahora',
          description: 'Guarda los cambios pendientes en IndexedDB sin abrir el diálogo del navegador.',
          combo: 'Ctrl+S',
          macCombo: 'Cmd+S',
          scope: 'global',
          match: function (e, ctx) { return ctx.mod && !e.altKey && !e.shiftKey && (e.code === 'KeyS' || ctx.key === 's'); },
          run: async function () {
            await flushPendingSave();
            showToast('Cambios guardados', 'success');
          }
        },
        {
          id: 'download-md',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Descargar en .md',
          description: 'Descarga la clase actual como archivo Markdown.',
          combo: 'Alt+M',
          scope: 'global',
          tooltipEl: function () { return dom.downloadMdBtn; },
          tooltipBase: 'Descargar la clase actual como .md',
          match: function (e, ctx) { return e.altKey && !e.shiftKey && !ctx.mod && e.code === 'KeyM'; },
          run: function () { downloadActiveNoteAsMd(); }
        },
        {
          id: 'export-json',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Exportar JSON',
          description: 'Descarga una copia de seguridad completa de tus clases e imágenes en JSON.',
          combo: 'Alt+J',
          scope: 'global',
          tooltipEl: function () { return dom.exportJsonBtn; },
          tooltipBase: 'Exportar copia de seguridad en JSON',
          match: function (e, ctx) { return e.altKey && !e.shiftKey && !ctx.mod && e.code === 'KeyJ'; },
          run: function () { exportBackupJson(); }
        },
        {
          id: 'shortcuts-help',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Ayuda de atajos',
          description: 'Abre esta ventana con la lista completa (? solo funciona cuando no estás escribiendo).',
          combo: 'Alt+Shift+H o ?',
          scope: 'global',
          tooltipEl: function () { return dom.shortcutsBtn; },
          tooltipBase: 'Atajos de teclado',
          match: function (e, ctx) {
            if (e.altKey && e.shiftKey && !ctx.mod && e.code === 'KeyH') return true;
            return e.key === '?' && !e.altKey && !ctx.mod && !ctx.inTextInput;
          },
          run: function () { openShortcutsModal(); }
        },
        {
          id: 'close-overlay',
          group: 'general',
          groupLabel: 'Atajos generales',
          label: 'Cerrar ventana / panel',
          description: 'Cierra el modal abierto, la ayuda, una imagen ampliada o la barra lateral en móvil.',
          combo: 'Esc',
          existing: true,
          scope: 'info'
        },

        // --- EDITOR (solo con el cursor en el contenido) ---
        {
          id: 'bold',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Negrita',
          description: 'Envuelve el texto seleccionado con **negrita**.',
          combo: 'Ctrl+B',
          macCombo: 'Cmd+B',
          existing: true,
          scope: 'editor',
          mdAction: 'bold',
          tooltipBase: 'Negrita',
          match: function (e, ctx) { return hasEditorKey(e, ctx) && ctx.mod && !e.altKey && !e.shiftKey && (e.code === 'KeyB' || ctx.key === 'b'); },
          run: function () { applyMarkdownFormat('bold'); }
        },
        {
          id: 'italic',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Cursiva',
          description: 'Envuelve el texto seleccionado con *cursiva*.',
          combo: 'Ctrl+I',
          macCombo: 'Cmd+I',
          existing: true,
          scope: 'editor',
          mdAction: 'italic',
          tooltipBase: 'Cursiva',
          match: function (e, ctx) { return hasEditorKey(e, ctx) && ctx.mod && !e.altKey && !e.shiftKey && (e.code === 'KeyI' || ctx.key === 'i'); },
          run: function () { applyMarkdownFormat('italic'); }
        },
        {
          id: 'strike',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Tachado',
          description: 'Envuelve el texto seleccionado con ~~tachado~~.',
          combo: 'Alt+Shift+X',
          scope: 'editor',
          mdAction: 'strike',
          tooltipBase: 'Tachado',
          match: function (e, ctx) { return hasEditorKey(e, ctx) && e.altKey && e.shiftKey && !ctx.mod && e.code === 'KeyX'; },
          run: function () { applyMarkdownFormat('strike'); }
        },
        {
          id: 'h1',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Título H1',
          description: 'Convierte o inicia la línea como encabezado principal (# ).',
          combo: 'Alt+Shift+1',
          scope: 'editor',
          mdAction: 'h1',
          tooltipBase: 'Título H1',
          match: function (e, ctx) { return hasEditorKey(e, ctx) && e.altKey && e.shiftKey && !ctx.mod && e.code === 'Digit1'; },
          run: function () { applyMarkdownFormat('h1'); }
        },
        {
          id: 'h2',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Título H2',
          description: 'Convierte o inicia la línea como subtítulo (## ).',
          combo: 'Alt+Shift+2',
          scope: 'editor',
          mdAction: 'h2',
          tooltipBase: 'Título H2',
          match: function (e, ctx) { return hasEditorKey(e, ctx) && e.altKey && e.shiftKey && !ctx.mod && e.code === 'Digit2'; },
          run: function () { applyMarkdownFormat('h2'); }
        },
        {
          id: 'h3',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Título H3',
          description: 'Convierte o inicia la línea como subtítulo menor (### ).',
          combo: 'Alt+Shift+3',
          scope: 'editor',
          mdAction: 'h3',
          tooltipBase: 'Título H3',
          match: function (e, ctx) { return hasEditorKey(e, ctx) && e.altKey && e.shiftKey && !ctx.mod && e.code === 'Digit3'; },
          run: function () { applyMarkdownFormat('h3'); }
        },
        {
          id: 'ol',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Lista numerada',
          description: 'Convierte o inicia una lista numerada (1. ).',
          combo: 'Ctrl+Shift+7',
          macCombo: 'Cmd+Shift+7',
          scope: 'editor',
          mdAction: 'ol',
          tooltipBase: 'Lista numerada',
          match: function (e, ctx) { return hasEditorKey(e, ctx) && ctx.mod && e.shiftKey && !e.altKey && e.code === 'Digit7'; },
          run: function () { applyMarkdownFormat('ol'); }
        },
        {
          id: 'list',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Lista con viñetas',
          description: 'Convierte o inicia una lista con guiones (- ).',
          combo: 'Ctrl+Shift+8',
          macCombo: 'Cmd+Shift+8',
          scope: 'editor',
          mdAction: 'list',
          tooltipBase: 'Lista con viñetas',
          match: function (e, ctx) { return hasEditorKey(e, ctx) && ctx.mod && e.shiftKey && !e.altKey && e.code === 'Digit8'; },
          run: function () { applyMarkdownFormat('list'); }
        },
        {
          id: 'task',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Lista de tareas',
          description: 'Inserta casillas de verificación (- [ ] ).',
          combo: 'Ctrl+Shift+9',
          macCombo: 'Cmd+Shift+9',
          scope: 'editor',
          mdAction: 'task',
          tooltipBase: 'Lista de tareas',
          match: function (e, ctx) { return hasEditorKey(e, ctx) && ctx.mod && e.shiftKey && !e.altKey && e.code === 'Digit9'; },
          run: function () { applyMarkdownFormat('task'); }
        },
        {
          id: 'quote',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Cita',
          description: 'Convierte o inicia un bloque de cita (> ).',
          combo: 'Alt+Q',
          scope: 'editor',
          mdAction: 'quote',
          tooltipBase: 'Cita',
          match: function (e, ctx) { return hasEditorKey(e, ctx) && e.altKey && !e.shiftKey && !ctx.mod && e.code === 'KeyQ'; },
          run: function () { applyMarkdownFormat('quote'); }
        },
        {
          id: 'link',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Enlace',
          description: 'Inserta la plantilla de enlace [texto](https://).',
          combo: 'Alt+K',
          scope: 'editor',
          mdAction: 'link',
          tooltipBase: 'Enlace',
          match: function (e, ctx) { return hasEditorKey(e, ctx) && e.altKey && !e.shiftKey && !ctx.mod && e.code === 'KeyK'; },
          run: function () { applyMarkdownFormat('link'); }
        },
        {
          id: 'code',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Código en línea',
          description: 'Envuelve el texto seleccionado con acentos graves.',
          combo: 'Alt+Shift+C',
          scope: 'editor',
          mdAction: 'code',
          tooltipBase: 'Código en línea',
          match: function (e, ctx) {
            return hasEditorKey(e, ctx) && e.altKey && e.shiftKey && !ctx.mod && e.code === 'KeyC';
          },
          run: function () { applyMarkdownFormat('code'); }
        },
        {
          id: 'codeblock',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Bloque de código',
          description: 'Inserta un bloque cercado de código de varias líneas.',
          combo: 'Alt+C',
          scope: 'editor',
          mdAction: 'codeblock',
          tooltipBase: 'Bloque de código',
          match: function (e, ctx) { return hasEditorKey(e, ctx) && e.altKey && !e.shiftKey && !ctx.mod && e.code === 'KeyC'; },
          run: function () { applyMarkdownFormat('codeblock'); }
        },
        {
          id: 'table',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Insertar tabla',
          description: 'Agrega una tabla Markdown básica de dos columnas.',
          combo: 'Alt+T',
          scope: 'editor',
          mdAction: 'table',
          tooltipBase: 'Insertar tabla',
          match: function (e, ctx) { return hasEditorKey(e, ctx) && e.altKey && !e.shiftKey && !ctx.mod && e.code === 'KeyT'; },
          run: function () { applyMarkdownFormat('table'); }
        },
        {
          id: 'image',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Insertar imagen',
          description: 'Abre el selector de archivos para insertar una o varias imágenes.',
          combo: 'Alt+G',
          scope: 'editor',
          mdAction: 'image',
          tooltipBase: 'Insertar imagen (o pega con Ctrl+V)',
          match: function (e, ctx) { return hasEditorKey(e, ctx) && e.altKey && !e.shiftKey && !ctx.mod && e.code === 'KeyG'; },
          run: function () { triggerImagePicker(); }
        },
        {
          id: 'undo',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Deshacer',
          description: 'Deshace cambios de escritura y también los cambios de formato aplicados con barra o atajos.',
          combo: 'Ctrl+Z',
          macCombo: 'Cmd+Z',
          existing: true,
          scope: 'info'
        },
        {
          id: 'tab-indent',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Sangría',
          description: 'Inserta 2 espacios en la posición del cursor (también se puede deshacer con Ctrl+Z).',
          combo: 'Tab',
          existing: true,
          scope: 'info'
        },
        {
          id: 'blocks-nav',
          group: 'editor',
          groupLabel: 'Atajos del editor',
          label: 'Navegar entre bloques',
          description: 'Al principio o final de un bloque, permite saltar entre párrafos e imágenes o quitar un bloque vacío.',
          combo: 'Retroceso / ↑ / ↓',
          existing: true,
          scope: 'info'
        }
      ];

      function getShortcutGroups() {
        const order = ['general', 'editor'];
        return order.map(function (groupKey) {
          const items = SHORTCUTS.filter(function (s) { return s.group === groupKey; });
          return {
            key: groupKey,
            label: items.length > 0 ? items[0].groupLabel : groupKey,
            items: items
          };
        }).filter(function (g) { return g.items.length > 0; });
      }

      function formatMdCell(text) {
        return String(text || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
      }

      function buildShortcutsMarkdown() {
        const lines = [
          'Esta guía se genera automáticamente a partir de la lista real de atajos de la aplicación.',
          '',
          '- En **Mac**, usa **Cmd** en lugar de **Ctrl**.',
          '- Los atajos con **Alt** o **Shift** usan la posición física de la tecla para funcionar bien en teclados latinoamericanos.',
          '- Cuando usas **AltGr** no se activan atajos.',
          '- Si tienes abierta una ventana o una imagen ampliada, solo funciona **Esc**.',
          '- Los atajos del editor funcionan únicamente cuando el cursor está dentro del contenido de la clase.',
          '- Los cambios de formato se pueden deshacer con **Ctrl+Z** (**Cmd+Z** en Mac).'
        ];

        getShortcutGroups().forEach(function (group) {
          lines.push('', '## ' + group.label, '');
          lines.push('| Atajo | Acción | Para qué sirve |');
          lines.push('| --- | --- | --- |');
          group.items.forEach(function (item) {
            const rawComboText = item.macCombo && item.macCombo !== item.combo
              ? item.combo + ' (' + item.macCombo + ' en Mac)'
              : item.combo;
            const comboText = rawComboText.includes('`')
              ? rawComboText.replace(/`/g, 'acento grave')
              : rawComboText;
            const actionLabel = item.existing ? item.label + ' *(ya existía)*' : item.label;
            lines.push('| ' + formatMdCell(comboText) + ' | ' + formatMdCell(actionLabel) + ' | ' + formatMdCell(item.description) + ' |');
          });
        });

        lines.push(
          '',
          '## Notas útiles',
          '',
          '- Puedes editar, etiquetar, mover a la papelera o eliminar esta clase con total libertad: no se volverá a crear automáticamente.',
          '- Los atajos se ajustaron para evitar conflictos con Brave Origin en Linux Debian, extensiones comunes y teclados latinoamericanos. Si en tu equipo Brave captura `Ctrl+K` o `Ctrl+E` (búsqueda en la barra de direcciones), puedes ajustar sus atajos en `brave://settings/system/shortcuts` o usar los botones visibles de la app.',
          '- También tienes el botón **Atajos** en la barra superior y cada botón de formato muestra su combinación al pasar el cursor.'
        );
        return lines.join('\n');
      }

      function buildShortcutsHelpNote() {
        const now = new Date().toISOString();
        return {
          id: SHORTCUTS_NOTE_ID,
          title: SHORTCUTS_NOTE_TITLE,
          content: buildShortcutsMarkdown(),
          tags: ['ayuda'],
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          rev: 1,
          testGroup: null,
          semilla: true
        };
      }

      async function ensureShortcutsHelpNoteOnce(dbNotes) {
        if (!state.db) return false;
        const alreadySeeded = await dbGetMeta(SHORTCUTS_META_KEY);
        if (alreadySeeded) return false;

        const targetTitleNorm = normalizeText(SHORTCUTS_NOTE_TITLE.trim());
        const existingMatch = (dbNotes || []).find(function (n) {
          if (!n) return false;
          if (n.id === SHORTCUTS_NOTE_ID) return true;
          return normalizeText(String(n.title || '').trim()) === targetTitleNorm;
        });

        if (existingMatch) {
          await dbSetMeta(SHORTCUTS_META_KEY, true);
          return false;
        }

        const helpNote = buildShortcutsHelpNote();
        const addRes = await dbAddNoteIfAbsent(helpNote);
        if (!addRes.ok) return false;

        await dbSetMeta(SHORTCUTS_META_KEY, true);
        if (!addRes.existed) {
          upsertNoteInMemory(helpNote);
          if (!state.activeNoteId) state.activeNoteId = helpNote.id;
          return true;
        }
        return false;
      }

      function renderShortcutsModal() {
        const body = dom.shortcutsModalBody;
        body.innerHTML = '';

        const intro = document.createElement('p');
        intro.className = 'shortcuts-intro';
        intro.textContent = 'Todos los atajos disponibles en la aplicación. En Mac, Cmd reemplaza a Ctrl. Los atajos del editor funcionan solo cuando el cursor está en el contenido de la clase.';
        body.appendChild(intro);

        getShortcutGroups().forEach(function (group) {
          const section = document.createElement('section');
          const heading = document.createElement('h3');
          heading.className = 'shortcuts-group-title';
          heading.textContent = group.label;
          section.appendChild(heading);

          const wrap = document.createElement('div');
          wrap.className = 'shortcuts-table-wrap';
          const table = document.createElement('table');
          table.className = 'shortcuts-table';

          const thead = document.createElement('thead');
          const hr = document.createElement('tr');
          ['Atajo', 'Acción'].forEach(function (col) {
            const th = document.createElement('th');
            th.textContent = col;
            hr.appendChild(th);
          });
          thead.appendChild(hr);
          table.appendChild(thead);

          const tbody = document.createElement('tbody');
          group.items.forEach(function (item) {
            const tr = document.createElement('tr');
            const tdKey = document.createElement('td');
            const kbd = document.createElement('kbd');
            kbd.className = 'shortcuts-kbd';
            kbd.textContent = getShortcutDisplay(item, IS_MAC);
            tdKey.appendChild(kbd);

            const tdDesc = document.createElement('td');
            const labelSpan = document.createElement('span');
            labelSpan.className = 'shortcuts-desc';
            labelSpan.textContent = item.label;
            tdDesc.appendChild(labelSpan);
            if (item.existing) {
              const badge = document.createElement('span');
              badge.className = 'shortcuts-note-badge';
              badge.textContent = 'existente';
              tdDesc.appendChild(badge);
            }
            const sub = document.createElement('span');
            sub.className = 'shortcuts-sub';
            sub.textContent = item.description;
            tdDesc.appendChild(sub);

            tr.appendChild(tdKey);
            tr.appendChild(tdDesc);
            tbody.appendChild(tr);
          });

          table.appendChild(tbody);
          wrap.appendChild(table);
          section.appendChild(wrap);
          body.appendChild(section);
        });
      }

      function openShortcutsModal() {
        renderShortcutsModal();
        dom.shortcutsOverlay.classList.add('open');
        if (dom.shortcutsDoneBtn) dom.shortcutsDoneBtn.focus();
      }

      function closeShortcutsModal() {
        dom.shortcutsOverlay.classList.remove('open');
      }

      function applyShortcutTooltips() {
        SHORTCUTS.forEach(function (item) {
          const combo = getShortcutDisplay(item, IS_MAC);
          if (item.mdAction) {
            const btn = dom.mdToolbar.querySelector('button[data-md="' + item.mdAction + '"]');
            if (btn) btn.title = item.tooltipBase + ' (' + combo + ')';
          }
          if (typeof item.tooltipEl === 'function') {
            const elOrList = item.tooltipEl();
            if (Array.isArray(elOrList)) {
              elOrList.forEach(function (el, idx) {
                if (!el) return;
                const base = Array.isArray(item.tooltipBase) ? item.tooltipBase[idx] : item.tooltipBase;
                el.title = base + ' (' + combo + ')';
              });
            } else if (elOrList) {
              elOrList.title = item.tooltipBase + ' (' + combo + ')';
            }
          }
        });
        if (dom.searchInput) {
          dom.searchInput.placeholder = 'Buscar clases... (' + (IS_MAC ? 'Cmd+K' : 'Ctrl+K') + ')';
        }
      }

      function handleGlobalKeydown(e) {
        if (e.key === 'Escape') {
          if (dom.lightboxOverlay.classList.contains('open')) { e.preventDefault(); closeLightbox(); return; }
          if (dom.shortcutsOverlay.classList.contains('open')) { e.preventDefault(); closeShortcutsModal(); return; }
          if (dom.modalOverlay.classList.contains('open')) { e.preventDefault(); closeModal(null); return; }
          if (dom.pageIndexPanel && !dom.pageIndexPanel.classList.contains('hidden')) { e.preventDefault(); closePageIndexPanel(); return; }
          if (state.mobileSidebarOpen) { e.preventDefault(); closeMobileSidebar(); }
          return;
        }

        // Con un modal, la ayuda o una imagen abiertos, solo debe funcionar Esc
        if (
          dom.lightboxOverlay.classList.contains('open') ||
          dom.shortcutsOverlay.classList.contains('open') ||
          dom.modalOverlay.classList.contains('open')
        ) {
          return;
        }

        // No activar atajos con AltGr (ni su emulación Ctrl+Alt en Windows/Linux)
        const isAltGr = Boolean(
          (typeof e.getModifierState === 'function' && e.getModifierState('AltGraph')) ||
          (!IS_MAC && e.ctrlKey && e.altKey)
        );
        if (isAltGr) return;

        const mod = IS_MAC ? e.metaKey : e.ctrlKey;
        const activeEl = document.activeElement;
        const ctx = {
          mod: mod,
          key: String(e.key || '').toLowerCase(),
          activeEl: activeEl,
          inTextInput: isTextInputFocused(activeEl),
          inEditor: Boolean(activeEl && dom.noteEditorBlocks.contains(activeEl)),
          activeNote: getActiveNote()
        };

        for (let i = 0; i < SHORTCUTS.length; i++) {
          const def = SHORTCUTS[i];
          if (typeof def.match !== 'function' || typeof def.run !== 'function') continue;
          if (def.match(e, ctx)) {
            e.preventDefault();
            def.run(e, ctx);
            return;
          }
        }
      }

      function bindEvents() {
        dom.collapseSidebarBtn.addEventListener('click', toggleSidebarCollapse);
        dom.openSidebarBtn.addEventListener('click', toggleSidebarCollapse);
        dom.sidebarBackdrop.addEventListener('click', closeMobileSidebar);

        dom.newNoteBtn.addEventListener('click', createNote);
        dom.sidebarSortBtn.addEventListener('click', resetSidebarSortToRecent);
        dom.emptyTrashBtn.addEventListener('click', emptyTrash);
        dom.trashToggleBtn.addEventListener('click', function () {
          state.view = state.view === 'trash' ? 'notes' : 'trash';
          state.searchQuery = ''; dom.searchInput.value = '';
          runSearchAndRenderSidebar(true);
        });

        dom.loadMoreBtn.addEventListener('click', appendNextNoteBatch);

        // Carga incremental del siguiente bloque de 50 dentro de la lista (sin mover Etiquetas, Papelera ni Pruebas)
        dom.sidebarScroll.addEventListener('scroll', function () {
          if (state.visibleCount >= state.filteredNotes.length) return;
          const el = dom.sidebarScroll;
          if (el.scrollTop + el.clientHeight >= el.scrollHeight - 80) {
            appendNextNoteBatch();
          }
        });

        dom.searchInput.addEventListener('input', function () {
          state.searchQuery = dom.searchInput.value;
          scheduleSearch();
        });
        dom.searchClearBtn.addEventListener('click', function () {
          state.searchQuery = ''; dom.searchInput.value = '';
          dom.searchClearBtn.classList.remove('visible');
          runSearchAndRenderSidebar(true);
          dom.searchInput.focus();
        });
        dom.clearTagFilterBtn.addEventListener('click', function () {
          state.activeTag = null;
          runSearchAndRenderSidebar(true);
        });

        dom.themeToggleBtn.addEventListener('click', toggleTheme);
        dom.shortcutsBtn.addEventListener('click', openShortcutsModal);
        dom.shortcutsCloseBtn.addEventListener('click', closeShortcutsModal);
        dom.shortcutsDoneBtn.addEventListener('click', closeShortcutsModal);
        dom.shortcutsOverlay.addEventListener('click', function (e) { if (e.target === dom.shortcutsOverlay) closeShortcutsModal(); });
        dom.exportJsonBtn.addEventListener('click', exportBackupJson);
        dom.importJsonBtn.addEventListener('click', function () { dom.importFileInput.value = ''; dom.importFileInput.click(); });
        dom.importFileInput.addEventListener('change', function (e) { handleImportFile(e.target.files && e.target.files[0]); });
        dom.downloadMdBtn.addEventListener('click', downloadActiveNoteAsMd);
        dom.storageAlertClose.addEventListener('click', hideStorageAlert);

        dom.backupReminderExportBtn.addEventListener('click', exportBackupJson);
        dom.backupReminderCloseBtn.addEventListener('click', function () {
          state.reminderSnoozed = true;
          dom.backupReminderBanner.classList.remove('visible');
        });

        // Resolución de conflictos entre pestañas
        dom.conflictLoadBtn.addEventListener('click', function () {
          if (!state.conflictInfo) return;
          const remote = state.conflictInfo.remoteNote;
          upsertNoteInMemory(remote);
          state.dirtyNoteId = null;
          state.conflictInfo = null;
          dom.conflictBanner.classList.remove('visible');
          setSaveStatus('saved');
          rebuildNoteMapAndSort();
          runSearchAndRenderSidebar(false);
          renderWorkspace();
          showToast('Se cargó la versión más reciente de la otra pestaña');
        });
        dom.conflictCopyBtn.addEventListener('click', async function () {
          const current = getActiveNote();
          if (!current || !state.conflictInfo) return;
          const remote = state.conflictInfo.remoteNote;
          const copyNote = {
            id: generateId('clase'),
            title: (current.title || 'Sin título') + ' (copia)',
            content: current.content,
            tags: current.tags.slice(),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            deletedAt: null,
            rev: 0,
            testGroup: null
          };
          const res = await dbSaveSingleNote(copyNote, true);
          if (!res.ok) { showStorageAlert('No se pudo guardar la copia: ' + res.error); return; }
          upsertNoteInMemory(remote);
          upsertNoteInMemory(res.note);
          state.dirtyNoteId = null;
          state.conflictInfo = null;
          dom.conflictBanner.classList.remove('visible');
          state.activeNoteId = res.note.id;
          rebuildNoteMapAndSort();
          broadcastSync({ type: 'reload-all' });
          runSearchAndRenderSidebar(true);
          renderWorkspace();
          showToast('Tu texto se guardó como copia aparte', 'success');
        });
        dom.conflictOverwriteBtn.addEventListener('click', async function () {
          const current = getActiveNote();
          if (!current) return;
          current.updatedAt = new Date().toISOString();
          await saveNoteNow(current, true);
          showToast('Se guardó tu versión');
        });

        dom.trashBannerRestoreBtn.addEventListener('click', function () { if (state.activeNoteId) restoreNote(state.activeNoteId); });
        dom.trashBannerDeleteBtn.addEventListener('click', function () { if (state.activeNoteId) permanentlyDeleteNote(state.activeNoteId); });

        dom.editModeBtn.addEventListener('click', function () { setMode('edit'); });
        dom.previewModeBtn.addEventListener('click', function () { setMode('preview'); });
        if (dom.pagePrevBtn) dom.pagePrevBtn.addEventListener('click', function () {
          const note = getActiveNote();
          if (note) goToPage(getActivePageIndex(note) - 1, { dir: 'prev' });
        });
        if (dom.pageNextBtn) dom.pageNextBtn.addEventListener('click', function () {
          const note = getActiveNote();
          if (note) goToPage(getActivePageIndex(note) + 1, { dir: 'next' });
        });
        if (dom.pageRenameBtn) dom.pageRenameBtn.addEventListener('click', function () {
          const note = getActiveNote();
          if (note) renamePageAt(getActivePageIndex(note));
        });
        if (dom.pageAddBtn) dom.pageAddBtn.addEventListener('click', addPageAfterCurrent);
        if (dom.pageDeleteBtn) dom.pageDeleteBtn.addEventListener('click', deleteCurrentPage);
        if (dom.pageIndexAddBtn) dom.pageIndexAddBtn.addEventListener('click', function () {
          closePageIndexPanel();
          addPageAfterCurrent();
        });
        if (dom.pageIndexCloseBtn) dom.pageIndexCloseBtn.addEventListener('click', closePageIndexPanel);
        if (dom.pageTitleInput) {
          dom.pageTitleInput.addEventListener('input', function () {
            const note = getActiveNote();
            if (!note || note.deletedAt) return;
            const activeIdx = getActivePageIndex(note);
            setPageTitleAt(note, activeIdx, dom.pageTitleInput.value);
            note.updatedAt = new Date().toISOString();
            indexSingleNote(note);
            scheduleAutosave(note.id);
            const btnName = dom.pageIndicatorWrap ? dom.pageIndicatorWrap.querySelector('.page-index-btn-name') : null;
            if (btnName) {
              const clean = sanitizePageTitle(dom.pageTitleInput.value);
              btnName.textContent = clean || ('Hoja ' + (activeIdx + 1));
            }
            if (dom.pageIndexPanel && !dom.pageIndexPanel.classList.contains('hidden')) {
              renderPageIndexPanel(note, false);
            }
          });
          dom.pageTitleInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); focusEditorSegment(0, 0); }
          });
        }
        document.addEventListener('click', function (e) {
          if (!dom.pageIndexPanel || dom.pageIndexPanel.classList.contains('hidden')) return;
          if (dom.pageBookBarWrap && !dom.pageBookBarWrap.contains(e.target)) {
            closePageIndexPanel();
          }
        });
        if (dom.bookPageStage) {
          let swipeStartX = 0;
          let swipeStartY = 0;
          let swipeTracking = false;
          dom.bookPageStage.addEventListener('touchstart', function (e) {
            swipeTracking = false;
            if (state.mode !== 'preview' && !(getActiveNote() && getActiveNote().deletedAt)) return;
            if (!e.touches || e.touches.length !== 1) return;
            const target = e.target;
            if (target && target.closest && target.closest('.table-wrap, .code-block, pre, input, textarea, button, a')) return;
            const note = getActiveNote();
            if (!note || splitNotePages(note.content).length <= 1) return;
            swipeStartX = e.touches[0].clientX;
            swipeStartY = e.touches[0].clientY;
            swipeTracking = true;
          }, { passive: true });
          dom.bookPageStage.addEventListener('touchend', function (e) {
            if (!swipeTracking) return;
            swipeTracking = false;
            if (!e.changedTouches || e.changedTouches.length !== 1) return;
            const dx = e.changedTouches[0].clientX - swipeStartX;
            const dy = e.changedTouches[0].clientY - swipeStartY;
            if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
            const note = getActiveNote();
            if (!note) return;
            if (dx < 0) goToPage(getActivePageIndex(note) + 1, { dir: 'next' });
            else goToPage(getActivePageIndex(note) - 1, { dir: 'prev' });
          }, { passive: true });
        }
        if (dom.editorScroll) {
          dom.editorScroll.addEventListener('wheel', cancelPendingScrollRestore, { passive: true });
          dom.editorScroll.addEventListener('touchstart', cancelPendingScrollRestore, { passive: true });
          dom.editorScroll.addEventListener('pointerdown', cancelPendingScrollRestore, { passive: true });
        }

        // Edición con debounce de 300 ms para guardado, búsqueda y vista previa
        dom.noteTitleInput.addEventListener('input', function () {
          const note = getActiveNote();
          if (!note || note.deletedAt) return;
          note.title = dom.noteTitleInput.value;
          note.updatedAt = new Date().toISOString();
          indexSingleNote(note);
          renderBreadcrumb(note);
          scheduleAutosave(note.id);
          if (state.previewTimer) clearTimeout(state.previewTimer);
          state.previewTimer = setTimeout(function () {
            state.previewTimer = null;
            renderNoteStats(note);
            runSearchAndRenderSidebar(false);
          }, DEBOUNCE_MS);
        });
        dom.noteTitleInput.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); focusEditorAtGlobalOffset(0, 0); }
        });

        // Al hacer clic en el espacio vacío del editor, enfoca el último bloque de texto
        dom.noteEditorBlocks.addEventListener('click', function (e) {
          if (e.target !== dom.noteEditorBlocks) return;
          const textareas = Array.from(dom.noteEditorBlocks.querySelectorAll('.editor-segment-textarea'));
          if (textareas.length > 0) {
            const last = textareas[textareas.length - 1];
            last.focus();
            last.setSelectionRange(last.value.length, last.value.length);
          }
        });

        // Pegado de imágenes (Ctrl+C / Ctrl+V)
        document.addEventListener('paste', function (e) {
          if (
            dom.modalOverlay.classList.contains('open') ||
            dom.shortcutsOverlay.classList.contains('open') ||
            dom.lightboxOverlay.classList.contains('open')
          ) return;
          const activeEl = document.activeElement;
          if (activeEl === dom.searchInput || (activeEl && activeEl.classList && activeEl.classList.contains('tag-add-input'))) return;
          const note = getActiveNote();
          if (!note || note.deletedAt) return;
          const clip = e.clipboardData;
          if (!clip) return;
          const imgFiles = [];
          if (clip.items) {
            for (let i = 0; i < clip.items.length; i++) {
              if (clip.items[i].kind === 'file' && clip.items[i].type.startsWith('image/')) {
                const f = clip.items[i].getAsFile();
                if (f) imgFiles.push(f);
              }
            }
          }
          if (imgFiles.length === 0 && clip.files) {
            for (let i = 0; i < clip.files.length; i++) {
              if (clip.files[i].type.startsWith('image/')) imgFiles.push(clip.files[i]);
            }
          }
          if (imgFiles.length > 0) { e.preventDefault(); insertImageFiles(imgFiles); }
        });

        dom.noteEditorBlocks.addEventListener('dragover', function (e) {
          if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) { e.preventDefault(); dom.noteEditorBlocks.classList.add('drag-over'); }
        });
        dom.noteEditorBlocks.addEventListener('dragleave', function (e) {
          if (e.target === dom.noteEditorBlocks) dom.noteEditorBlocks.classList.remove('drag-over');
        });
        dom.noteEditorBlocks.addEventListener('drop', function (e) {
          dom.noteEditorBlocks.classList.remove('drag-over');
          if (!e.dataTransfer || !e.dataTransfer.files) return;
          const files = Array.from(e.dataTransfer.files).filter(function (f) { return f.type.startsWith('image/'); });
          if (files.length > 0) { e.preventDefault(); insertImageFiles(files); }
        });

        dom.insertImageInput.addEventListener('change', function (e) {
          if (e.target.files && e.target.files.length > 0) insertImageFiles(e.target.files);
          dom.insertImageInput.value = '';
        });

        dom.noteContentPreview.addEventListener('click', function (e) {
          const copyBtn = e.target.closest('button[data-copy-code="true"]');
          if (copyBtn) {
            const block = copyBtn.closest('.code-block');
            const codeEl = block ? block.querySelector('pre code') : null;
            if (!codeEl) return;
            copyTextToClipboard(codeEl.textContent || '')
              .then(function () {
                copyBtn.textContent = 'Copiado';
                copyBtn.classList.add('copied');
                if (copyBtn._copyTimer) clearTimeout(copyBtn._copyTimer);
                copyBtn._copyTimer = setTimeout(function () {
                  copyBtn.textContent = 'Copiar';
                  copyBtn.classList.remove('copied');
                }, 2000);
              })
              .catch(function () { showToast('No se pudo copiar el código.', 'error'); });
            return;
          }
          const img = e.target.closest('img[data-lightbox="true"]');
          if (img) openLightbox(img.src, img.alt || '');
        });

        dom.lightboxCloseBtn.addEventListener('click', closeLightbox);
        dom.lightboxOverlay.addEventListener('click', function (e) { if (e.target === dom.lightboxOverlay) closeLightbox(); });

        dom.mdToolbar.addEventListener('mousedown', function (e) {
          if (e.target.closest('button[data-highlight]')) {
            e.preventDefault();
          }
        });
        dom.mdToolbar.addEventListener('click', function (e) {
          const hlBtn = e.target.closest('button[data-highlight]');
          if (hlBtn) {
            applyHighlight(hlBtn.getAttribute('data-highlight'));
            return;
          }
          const btn = e.target.closest('button[data-md]');
          if (!btn) return;
          const action = btn.getAttribute('data-md');
          if (action === 'image') { dom.insertImageInput.value = ''; dom.insertImageInput.click(); return; }
          applyMarkdownFormat(action);
        });

        dom.modalOverlay.addEventListener('click', function (e) { if (e.target === dom.modalOverlay) closeModal(null); });
        dom.modalForm.addEventListener('submit', function (e) {
          e.preventDefault();
          const submitBtn = dom.modalActions.querySelector('button[type="submit"]');
          if (!dom.modalInput.classList.contains('hidden')) closeModal(dom.modalInput.value);
          else if (submitBtn && submitBtn.dataset.submitValue === 'true') closeModal(true);
        });

        document.addEventListener('keydown', handleGlobalKeydown);

        // Guardar cambios pendientes antes de salir u ocultar la pestaña
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'hidden') flushPendingSave();
        });
        window.addEventListener('pagehide', function () { flushPendingSave(); });
        window.addEventListener('beforeunload', function () { flushPendingSave(); });
        window.addEventListener('resize', function () {
          if (!isMobile() && state.mobileSidebarOpen) closeMobileSidebar();
          if (state.mode === 'edit' && getActiveNote() && !getActiveNote().deletedAt) autoResizeTextarea();
        });
      }

      /* =====================================================================
         17. INICIALIZACIÓN Y ALMACENAMIENTO PERSISTENTE
         ===================================================================== */
      async function requestPersistentStorage() {
        try {
          if (!navigator.storage || typeof navigator.storage.persist !== 'function') {
            state.storagePersisted = 'unsupported';
            return { supported: false, persisted: false };
          }
          if (typeof navigator.storage.persisted === 'function') {
            const alreadyPersisted = await navigator.storage.persisted();
            if (alreadyPersisted) {
              state.storagePersisted = true;
              return { supported: true, persisted: true };
            }
          }
          const granted = await navigator.storage.persist();
          state.storagePersisted = Boolean(granted);
          return { supported: true, persisted: Boolean(granted) };
        } catch (_) {
          state.storagePersisted = false;
          return { supported: true, persisted: false, error: true };
        }
      }

      function isRunningStandalone() {
        try {
          return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
            window.navigator.standalone === true;
        } catch (_) {
          return false;
        }
      }

      function isIosSafari() {
        const ua = navigator.userAgent || '';
        const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
        return isIos && isSafari;
      }

      function initPwaInstall() {
        if (!dom.installAppBtn || isRunningStandalone()) return;
        let deferredPrompt = null;

        if (isIosSafari()) {
          dom.installAppBtn.classList.remove('hidden');
        }

        window.addEventListener('beforeinstallprompt', function (event) {
          event.preventDefault();
          deferredPrompt = event;
          dom.installAppBtn.classList.remove('hidden');
        });

        window.addEventListener('appinstalled', function () {
          deferredPrompt = null;
          dom.installAppBtn.classList.add('hidden');
          showToast('Apuntes instalada correctamente.', 'success');
        });

        dom.installAppBtn.addEventListener('click', async function () {
          if (deferredPrompt) {
            deferredPrompt.prompt();
            try { await deferredPrompt.userChoice; } catch (_) {}
            deferredPrompt = null;
            dom.installAppBtn.classList.add('hidden');
            return;
          }
          if (isIosSafari()) {
            await openModal({
              title: 'Instalar Apuntes en iPhone/iPad',
              message: 'Toca el botón Compartir en Safari y selecciona «Añadir a pantalla de inicio» para abrir tus apuntes sin conexión.',
              buttons: [{ label: 'Entendido', value: true, className: 'btn btn-primary', submit: true }]
            });
          }
        });
      }

      function registerServiceWorker() {
        if (!('serviceWorker' in navigator)) return;
        const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
        if (location.protocol !== 'https:' && !isLocal) return;

        const hadController = Boolean(navigator.serviceWorker.controller);
        let refreshing = false;

        navigator.serviceWorker.addEventListener('controllerchange', function () {
          if (!hadController || refreshing) return;
          refreshing = true;
          flushPendingSave();
          showToast('Nueva versión lista. Actualizando…');
          setTimeout(function () { window.location.reload(); }, 450);
        });

        navigator.serviceWorker.register('./sw.js', { scope: './' }).then(function (registration) {
          document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'visible') {
              registration.update().catch(function () {});
            }
          });
        }).catch(function () {});
      }

      async function init() {
        loadTheme();
        applyShortcutTooltips();
        setSaveStatus('saved');
        initCrossTabSync();
        initPwaInstall();
        registerServiceWorker();
        account = await window.Auth.ready;
        DB_NAME = BASE_DB_NAME + account.dbSuffix;
        initCloud();
        bindEvents();
        await loadInitialData();
        runSearchAndRenderSidebar(true);
        renderWorkspace();
        requestPersistentStorage();
        startSync();
      }

      function initCloud() {
        document.getElementById('accountName').textContent = account.nombre || account.usuario;
        document.getElementById('logoutBtn').addEventListener('click', async function () {
          const ok = await openConfirmModal({
            title: 'Cerrar sesión',
            message: 'Tus notas se quedan guardadas en este navegador. Vuelve a iniciar sesión para verlas.',
            confirmText: 'Cerrar sesión'
          });
          if (!ok) return;
          await flushPendingSave();
          await window.Sync.now();
          await window.Auth.logout();
        });
      }

      function startSync() {
        const status = document.getElementById('syncStatus');
        if (!state.db) { status.textContent = 'Sin sincronización'; return; }
        window.Sync.start({
          db: state.db,
          isBusy: function () { return Boolean(state.dirtyNoteId || state.saveTimer || state.conflictInfo); },
          onStatus: function (text) { status.textContent = text; },
          onChange: async function (result) {
            state.notes = await dbGetAll(STORE_NOTES);
            state.searchCache.clear();
            state.notes.forEach(function (n) { indexSingleNote(n); state.expectedRevMap.set(n.id, n.rev); });
            (await dbGetAll(STORE_IMAGES)).forEach(function (im) { state.images[im.id] = im; });
            rebuildNoteMapAndSort();
            const lostActive = state.activeNoteId && !state.noteMap.has(state.activeNoteId);
            if (lostActive || !state.activeNoteId) {
              const next = state.notes.find(function (n) { return !n.deletedAt; });
              state.activeNoteId = next ? next.id : null;
            }
            runSearchAndRenderSidebar(false);
            if (lostActive || result.changed.indexOf(state.activeNoteId) !== -1) renderWorkspace();
            broadcastSync({ type: 'reload-all' });
            if (result.copies) showToast('Una clase cambió en dos dispositivos: se guardaron ambas versiones.', 'error');
          }
        });
      }

      init();
    })();
