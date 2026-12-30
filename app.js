/* MeetNames OCR - Main Application Logic (Vanilla JS, Offline-First PWA) */
'use strict';

(() => {
  const TESSERACT_CONFIG = {
    workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
    corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
    langPath: 'https://tessdata.projectnaptha.com/4.0.0',
    cacheMethod: 'write'
  };

  const MAX_CANVAS_DIM = 2600;
  const MIN_NORM_SIZE = 0.035;
  const HANDLES = ['nw', 'ne', 'sw', 'se', 'n', 's', 'w', 'e'];

  // In-memory state (images always mirrored from IndexedDB)
  const state = {
    images: [],
    thumbUrls: new Map(),
    editorImageId: null,
    editorObjectUrl: null,
    editorMode: 'mask', // 'mask' | 'crop'
    selectedMaskId: null,
    draftCrop: null,
    draftMasks: [],
    draftFillMode: 'auto',
    draftFillColor: '#202124',
    isScanning: false,
    cancelRequested: false,
    saveTimer: null,
    namesSaveTimer: null,
    swRegistration: null
  };

  // DOM Elements
  const el = {
    storageSubtitle: document.getElementById('storage-subtitle'),
    btnOfflineCache: document.getElementById('btn-offline-cache'),
    offlineDot: document.getElementById('offline-dot'),
    offlineLabel: document.getElementById('offline-label'),
    btnThemeToggle: document.getElementById('btn-theme-toggle'),
    themeIconMoon: document.getElementById('theme-icon-moon'),
    themeIconSun: document.getElementById('theme-icon-sun'),

    dropzone: document.getElementById('dropzone'),
    fileInput: document.getElementById('file-input'),

    optGrayscale: document.getElementById('opt-grayscale'),
    optUpscale: document.getElementById('opt-upscale'),
    optInvert: document.getElementById('opt-invert'),

    progressPanel: document.getElementById('progress-panel'),
    progressTitle: document.getElementById('progress-title'),
    progressPct: document.getElementById('progress-pct'),
    progressBarTrack: document.getElementById('progress-bar-track'),
    progressBarFill: document.getElementById('progress-bar-fill'),
    progressSub: document.getElementById('progress-sub'),
    btnCancelScan: document.getElementById('btn-cancel-scan'),

    batchCountBadge: document.getElementById('batch-count-badge'),
    btnCompileFromScans: document.getElementById('btn-compile-from-scans'),
    btnClearBatch: document.getElementById('btn-clear-batch'),
    batchEmpty: document.getElementById('batch-empty'),
    batchGrid: document.getElementById('batch-grid'),

    nameCountBadge: document.getElementById('name-count-badge'),
    btnCopyList: document.getElementById('btn-copy-list'),
    btnSortNames: document.getElementById('btn-sort-names'),
    btnDedupeNames: document.getElementById('btn-dedupe-names'),
    btnClearNames: document.getElementById('btn-clear-names'),
    namesTextarea: document.getElementById('names-textarea'),

    bottomAddBtn: document.getElementById('bottom-add-btn'),
    bottomScanBtn: document.getElementById('bottom-scan-btn'),
    bottomScanLabel: document.getElementById('bottom-scan-label'),
    bottomCopyBtn: document.getElementById('bottom-copy-btn'),

    editorModal: document.getElementById('editor-modal'),
    editorCloseBtn: document.getElementById('editor-close-btn'),
    editorDoneBtn: document.getElementById('editor-done-btn'),
    editorTitle: document.getElementById('editor-title'),
    editorMeta: document.getElementById('editor-meta'),
    tabModeMask: document.getElementById('tab-mode-mask'),
    tabModeCrop: document.getElementById('tab-mode-crop'),
    editorStageWrap: document.getElementById('editor-stage-wrap'),
    editorStage: document.getElementById('editor-stage'),
    editorImage: document.getElementById('editor-image'),
    cropOverlay: document.getElementById('crop-overlay'),
    cropBox: document.getElementById('crop-box'),
    masksLayer: document.getElementById('masks-layer'),

    maskControls: document.getElementById('mask-controls'),
    cropControls: document.getElementById('crop-controls'),
    btnAddRect: document.getElementById('btn-add-rect'),
    btnAddCircle: document.getElementById('btn-add-circle'),
    btnDeleteMask: document.getElementById('btn-delete-mask'),
    btnClearMasks: document.getElementById('btn-clear-masks'),
    maskCustomColor: document.getElementById('mask-custom-color'),
    btnCopyMasksBatch: document.getElementById('btn-copy-masks-batch'),
    btnScanSingle: document.getElementById('btn-scan-single'),
    btnResetCrop: document.getElementById('btn-reset-crop'),
    btnApplyCropView: document.getElementById('btn-apply-crop-view'),

    confirmModal: document.getElementById('confirm-modal'),
    confirmTitle: document.getElementById('confirm-title'),
    confirmMessage: document.getElementById('confirm-message'),
    confirmCancelBtn: document.getElementById('confirm-cancel-btn'),
    confirmOkBtn: document.getElementById('confirm-ok-btn'),

    toastContainer: document.getElementById('toast-container')
  };

  /* --------------------------------------------------------------------------
   * Utilities: IDs, Toast, Confirm, Theme, Storage Badge
   * ------------------------------------------------------------------------ */

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function clamp(val, min, max) {
    return Math.min(Math.max(val, min), max);
  }

  function showToast(message, type = 'default', duration = 2600) {
    const t = document.createElement('div');
    t.className = `toast ${type !== 'default' ? type : ''}`;
    t.textContent = message;
    el.toastContainer.appendChild(t);
    setTimeout(() => {
      t.classList.add('out');
      setTimeout(() => t.remove(), 220);
    }, duration);
  }

  function showConfirm(title, message, okLabel = 'Confirm') {
    return new Promise((resolve) => {
      el.confirmTitle.textContent = title;
      el.confirmMessage.textContent = message;
      el.confirmOkBtn.textContent = okLabel;
      el.confirmModal.hidden = false;

      const cleanup = (result) => {
        el.confirmModal.hidden = true;
        el.confirmCancelBtn.removeEventListener('click', onCancel);
        el.confirmOkBtn.removeEventListener('click', onOk);
        el.confirmModal.removeEventListener('click', onBackdrop);
        resolve(result);
      };
      const onCancel = () => cleanup(false);
      const onOk = () => cleanup(true);
      const onBackdrop = (e) => {
        if (e.target === el.confirmModal) cleanup(false);
      };

      el.confirmCancelBtn.addEventListener('click', onCancel);
      el.confirmOkBtn.addEventListener('click', onOk);
      el.confirmModal.addEventListener('click', onBackdrop);
    });
  }

  function applyTheme(theme) {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', resolved);
    el.themeIconMoon.hidden = resolved === 'dark';
    el.themeIconSun.hidden = resolved !== 'dark';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', resolved === 'dark' ? '#0c171b' : '#0f5c6e');
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 KB';
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  async function updateStorageSubtitle() {
    const totalBytes = state.images.reduce((sum, img) => sum + (img.size || 0), 0);
    const est = await MeetDB.getStorageEstimate();
    if (est && est.usage) {
      el.storageSubtitle.textContent = `${state.images.length} saved · ${formatBytes(totalBytes)}`;
    } else {
      el.storageSubtitle.textContent = `${state.images.length} saved locally`;
    }
  }

  function isCropped(crop) {
    if (!crop) return false;
    return crop.x > 0.005 || crop.y > 0.005 || crop.w < 0.995 || crop.h < 0.995;
  }

  function withNaturalPx(rect, width, height) {
    return {
      ...rect,
      px: {
        x: Math.round(rect.x * (width || 1)),
        y: Math.round(rect.y * (height || 1)),
        w: Math.round(rect.w * (width || 1)),
        h: Math.round(rect.h * (height || 1))
      }
    };
  }

  /* --------------------------------------------------------------------------
   * Service Worker & Offline OCR Asset Status
   * ------------------------------------------------------------------------ */

  function setOfflineUI(statusText, mode) {
    el.offlineLabel.textContent = statusText;
    el.offlineDot.classList.remove('ready', 'busy');
    if (mode === 'ready') el.offlineDot.classList.add('ready');
    if (mode === 'busy') el.offlineDot.classList.add('busy');
  }

  async function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) {
      setOfflineUI('No SW', 'default');
      return;
    }
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      state.swRegistration = reg;

      navigator.serviceWorker.addEventListener('message', (event) => {
        const data = event.data || {};
        if (data.type === 'CACHE_STATUS') {
          if (data.status && data.status.ready) {
            setOfflineUI('Offline Ready', 'ready');
          } else {
            setOfflineUI('Cache OCR', 'default');
          }
        } else if (data.type === 'OCR_CACHE_PROGRESS') {
          setOfflineUI(`Caching ${data.done}/${data.total}`, 'busy');
        } else if (data.type === 'OCR_CACHE_COMPLETE') {
          if (data.status && data.status.ready) {
            setOfflineUI('Offline Ready', 'ready');
            showToast('OCR engine cached for offline use!', 'success');
          } else {
            setOfflineUI('Cache OCR', 'default');
            showToast('Some OCR assets failed to cache. Check connection.', 'error', 3600);
          }
        }
      });

      const active = reg.active || navigator.serviceWorker.controller;
      if (active) {
        active.postMessage({ type: 'GET_CACHE_STATUS' });
      }
      navigator.serviceWorker.ready.then((r) => {
        if (r.active) r.active.postMessage({ type: 'GET_CACHE_STATUS' });
      });
    } catch (err) {
      console.warn('SW registration failed:', err);
      setOfflineUI('Online Only', 'default');
    }
  }

  async function triggerOcrCache() {
    if (!('serviceWorker' in navigator)) {
      showToast('Offline caching requires HTTPS and Service Worker support.', 'error');
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    if (reg.active) {
      setOfflineUI('Caching…', 'busy');
      showToast('Downloading Tesseract OCR assets for offline use…');
      reg.active.postMessage({ type: 'CACHE_OCR_ASSETS' });
    }
  }

  /* --------------------------------------------------------------------------
   * Image Upload & Batch Grid Rendering
   * ------------------------------------------------------------------------ */

  function readImageDimensions(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Could not decode image.'));
      };
      img.src = url;
    });
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (!files.length) {
      showToast('Please select image files (PNG, JPG, WebP).', 'error');
      return;
    }

    const records = [];
    for (const file of files) {
      try {
        const dims = await readImageDimensions(file);
        const defaultCrop = withNaturalPx({ x: 0, y: 0, w: 1, h: 1 }, dims.width, dims.height);
        records.push({
          id: uid('img'),
          name: file.name || `Screenshot ${state.images.length + records.length + 1}`,
          type: file.type || 'image/png',
          size: file.size || 0,
          width: dims.width,
          height: dims.height,
          blob: file,
          createdAt: Date.now() + records.length,
          crop: defaultCrop,
          masks: [],
          maskFillMode: 'auto',
          maskFillColor: '#202124',
          lastOcrText: '',
          lastOcrLines: [],
          lastOcrAt: null,
          status: 'pending'
        });
      } catch (err) {
        console.warn('Skipping unreadable file:', file.name, err);
      }
    }

    if (!records.length) {
      showToast('Could not read any of the selected images.', 'error');
      return;
    }

    await MeetDB.addImages(records);
    state.images.push(...records);
    renderBatchGrid();
    updateStorageSubtitle();
    showToast(`Added ${records.length} screenshot${records.length > 1 ? 's' : ''}`, 'success');
  }

  function getThumbUrl(rec) {
    let url = state.thumbUrls.get(rec.id);
    if (!url && rec.blob) {
      url = URL.createObjectURL(rec.blob);
      state.thumbUrls.set(rec.id, url);
    }
    return url;
  }

  function revokeThumbUrl(id) {
    const url = state.thumbUrls.get(id);
    if (url) {
      URL.revokeObjectURL(url);
      state.thumbUrls.delete(id);
    }
  }

  function renderBatchGrid() {
    const count = state.images.length;
    el.batchCountBadge.textContent = String(count);
    el.btnClearBatch.disabled = count === 0;
    el.batchEmpty.hidden = count > 0;
    el.batchGrid.innerHTML = '';

    const hasAnyScanned = state.images.some((i) => i.status === 'scanned');
    el.btnCompileFromScans.hidden = !hasAnyScanned;

    const pendingCount = state.images.filter((i) => i.status !== 'scanned').length;
    if (state.isScanning) {
      el.bottomScanLabel.textContent = 'Scanning…';
    } else if (pendingCount > 0 && count > 0) {
      el.bottomScanLabel.textContent = `Scan (${pendingCount})`;
    } else if (count > 0) {
      el.bottomScanLabel.textContent = 'Re-scan All';
    } else {
      el.bottomScanLabel.textContent = 'Scan Batch';
    }

    const frag = document.createDocumentFragment();
    for (const img of state.images) {
      const card = document.createElement('article');
      card.className = 'shot-card';

      const thumbBtn = document.createElement('button');
      thumbBtn.type = 'button';
      thumbBtn.className = 'shot-thumb-btn';
      thumbBtn.setAttribute('aria-label', `Edit crop and masks for ${img.name}`);
      thumbBtn.addEventListener('click', () => openEditor(img.id));

      const imageEl = document.createElement('img');
      imageEl.src = getThumbUrl(img);
      imageEl.alt = img.name;
      imageEl.loading = 'lazy';
      thumbBtn.appendChild(imageEl);

      const badges = document.createElement('div');
      badges.className = 'shot-badges';

      const statusBadge = document.createElement('span');
      statusBadge.className = `badge ${img.status === 'scanned' ? 'badge-scanned' : 'badge-pending'}`;
      statusBadge.textContent = img.status === 'scanned'
        ? `✓ ${(img.lastOcrLines || []).length} found`
        : 'Pending';
      badges.appendChild(statusBadge);

      if (isCropped(img.crop)) {
        const cropBadge = document.createElement('span');
        cropBadge.className = 'badge badge-meta';
        cropBadge.textContent = 'Cropped';
        badges.appendChild(cropBadge);
      }

      if (img.masks && img.masks.length > 0) {
        const maskBadge = document.createElement('span');
        maskBadge.className = 'badge badge-meta';
        maskBadge.textContent = `${img.masks.length} mask${img.masks.length > 1 ? 's' : ''}`;
        badges.appendChild(maskBadge);
      }

      thumbBtn.appendChild(badges);
      card.appendChild(thumbBtn);

      const body = document.createElement('div');
      body.className = 'shot-body';

      const nameEl = document.createElement('div');
      nameEl.className = 'shot-name';
      nameEl.textContent = img.name;
      nameEl.title = img.name;
      body.appendChild(nameEl);

      const metaEl = document.createElement('div');
      metaEl.className = 'shot-meta';
      metaEl.textContent = `${img.width}×${img.height} · ${formatBytes(img.size)}`;
      body.appendChild(metaEl);

      const actions = document.createElement('div');
      actions.className = 'shot-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-secondary btn-edit';
      editBtn.textContent = 'Crop / Mask';
      editBtn.addEventListener('click', () => openEditor(img.id));
      actions.appendChild(editBtn);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-ghost-danger btn-del';
      delBtn.setAttribute('aria-label', `Delete ${img.name}`);
      delBtn.title = 'Delete screenshot';
      delBtn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`;
      delBtn.addEventListener('click', () => deleteSingleImage(img.id, img.name));
      actions.appendChild(delBtn);

      body.appendChild(actions);
      card.appendChild(body);
      frag.appendChild(card);
    }

    el.batchGrid.appendChild(frag);
  }

  async function deleteSingleImage(id, name) {
    const ok = await showConfirm('Delete Screenshot?', `Remove "${name}" from local storage?`, 'Delete');
    if (!ok) return;
    await MeetDB.deleteImage(id);
    revokeThumbUrl(id);
    state.images = state.images.filter((i) => i.id !== id);
    renderBatchGrid();
    updateStorageSubtitle();
    showToast('Screenshot deleted');
  }

  async function clearBatch() {
    if (!state.images.length) return;
    const ok = await showConfirm(
      'Clear Entire Batch?',
      `This permanently deletes all ${state.images.length} saved screenshots, crops, and masks from IndexedDB. Your compiled names list will stay untouched.`,
      'Clear Batch'
    );
    if (!ok) return;
    await MeetDB.clearImages();
    for (const id of Array.from(state.thumbUrls.keys())) revokeThumbUrl(id);
    state.images = [];
    renderBatchGrid();
    updateStorageSubtitle();
    showToast('Batch cleared');
  }

  /* --------------------------------------------------------------------------
   * Per-Image Editor: Non-Destructive Crop & Shape Masking (8 Handles + Drag)
   * ------------------------------------------------------------------------ */

  function getEditorRecord() {
    return state.images.find((i) => i.id === state.editorImageId) || null;
  }

  function openEditor(id) {
    const rec = state.images.find((i) => i.id === id);
    if (!rec) return;

    state.editorImageId = rec.id;
    state.editorMode = 'mask';
    state.selectedMaskId = null;
    state.draftCrop = rec.crop
      ? { x: rec.crop.x, y: rec.crop.y, w: rec.crop.w, h: rec.crop.h }
      : { x: 0, y: 0, w: 1, h: 1 };
    state.draftMasks = (rec.masks || []).map((m) => ({
      id: m.id,
      type: m.type,
      x: m.x,
      y: m.y,
      w: m.w,
      h: m.h
    }));
    state.draftFillMode = rec.maskFillMode || 'auto';
    state.draftFillColor = rec.maskFillColor || '#202124';

    if (state.editorObjectUrl) URL.revokeObjectURL(state.editorObjectUrl);
    state.editorObjectUrl = URL.createObjectURL(rec.blob);
    el.editorImage.src = state.editorObjectUrl;
    el.editorTitle.textContent = rec.name;
    el.editorMeta.textContent = `${rec.width} × ${rec.height} px`;
    el.maskCustomColor.value = state.draftFillColor;

    updateFillChipsUI();
    setEditorMode('mask');
    renderEditorOverlays();
    el.editorModal.hidden = false;
  }

  async function closeEditor() {
    await flushEditorSave();
    el.editorModal.hidden = true;
    state.editorImageId = null;
    state.selectedMaskId = null;
    if (state.editorObjectUrl) {
      URL.revokeObjectURL(state.editorObjectUrl);
      state.editorObjectUrl = null;
    }
    el.editorImage.removeAttribute('src');
    renderBatchGrid();
  }

  function scheduleEditorSave() {
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => {
      flushEditorSave();
    }, 150);
  }

  async function flushEditorSave() {
    clearTimeout(state.saveTimer);
    const rec = getEditorRecord();
    if (!rec) return;
    const cropWithPx = withNaturalPx(state.draftCrop, rec.width, rec.height);
    const masksWithPx = state.draftMasks.map((m) => withNaturalPx(m, rec.width, rec.height));

    const updated = await MeetDB.updateImage(rec.id, {
      crop: cropWithPx,
      masks: masksWithPx,
      maskFillMode: state.draftFillMode,
      maskFillColor: state.draftFillColor
    });
    const idx = state.images.findIndex((i) => i.id === rec.id);
    if (idx !== -1) state.images[idx] = updated;
  }

  function setEditorMode(mode) {
    state.editorMode = mode;
    const isMask = mode === 'mask';
    el.tabModeMask.classList.toggle('active', isMask);
    el.tabModeMask.setAttribute('aria-selected', String(isMask));
    el.tabModeCrop.classList.toggle('active', !isMask);
    el.tabModeCrop.setAttribute('aria-selected', String(!isMask));

    el.maskControls.hidden = !isMask;
    el.cropControls.hidden = isMask;
    el.cropOverlay.hidden = isMask;
    el.masksLayer.hidden = !isMask;

    renderEditorOverlays();
  }

  function updateFillChipsUI() {
    document.querySelectorAll('.fill-chip[data-fill-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.fillMode === state.draftFillMode);
    });
    document.querySelector('.custom-chip').classList.toggle('active', state.draftFillMode === 'custom');
  }

  function renderMaskButtonsUI() {
    el.btnDeleteMask.disabled = !state.selectedMaskId;
    el.btnClearMasks.disabled = state.draftMasks.length === 0;
  }

  function positionRectEl(node, rect) {
    node.style.left = `${rect.x * 100}%`;
    node.style.top = `${rect.y * 100}%`;
    node.style.width = `${rect.w * 100}%`;
    node.style.height = `${rect.h * 100}%`;
  }

  function renderEditorOverlays() {
    // Update crop box
    if (state.draftCrop) {
      positionRectEl(el.cropBox, state.draftCrop);
    }

    // Rebuild mask layer
    el.masksLayer.innerHTML = '';

    // In mask mode, show a subtle dashed crop guide if cropped
    if (state.editorMode === 'mask' && isCropped(state.draftCrop)) {
      const guide = document.createElement('div');
      guide.style.position = 'absolute';
      guide.style.pointerEvents = 'none';
      guide.style.border = '1.5px dashed rgba(255,255,255,0.85)';
      guide.style.boxShadow = '0 0 0 9999px rgba(6, 14, 18, 0.32)';
      positionRectEl(guide, state.draftCrop);
      el.masksLayer.appendChild(guide);
    }

    for (const m of state.draftMasks) {
      const node = document.createElement('div');
      node.className = `mask-shape ${m.type === 'circle' ? 'circle' : ''} ${m.id === state.selectedMaskId ? 'selected' : ''}`;
      node.dataset.maskId = m.id;
      positionRectEl(node, m);

      // Attach all 8 resize handles (4 corners + 4 edge midpoints "|")
      for (const h of HANDLES) {
        const handle = document.createElement('div');
        const isCorner = h.length === 2;
        handle.className = `handle ${isCorner ? 'corner' : 'edge'} ${h}`;
        handle.dataset.handle = h;
        handle.setAttribute('aria-label', `Resize mask ${h}`);
        node.appendChild(handle);
      }

      attachDragResize(
        node,
        () => state.draftMasks.find((x) => x.id === m.id),
        (next) => {
          const target = state.draftMasks.find((x) => x.id === m.id);
          if (!target) return;
          target.x = next.x;
          target.y = next.y;
          target.w = next.w;
          target.h = next.h;
          positionRectEl(node, target);
          scheduleEditorSave();
        },
        () => {
          if (state.selectedMaskId !== m.id) {
            state.selectedMaskId = m.id;
            renderEditorOverlays();
            renderMaskButtonsUI();
          }
        }
      );

      el.masksLayer.appendChild(node);
    }

    renderMaskButtonsUI();
  }

  function attachDragResize(targetEl, getRect, onUpdate, onSelect) {
    targetEl.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      const rect = getRect();
      if (!rect) return;

      e.stopPropagation();
      if (onSelect) onSelect();

      const handleEl = e.target.closest('[data-handle]');
      const handle = handleEl ? handleEl.dataset.handle : 'move';
      const stageRect = el.editorStage.getBoundingClientRect();
      if (stageRect.width < 1 || stageRect.height < 1) return;

      const startX = e.clientX;
      const startY = e.clientY;
      const orig = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
      const pointerId = e.pointerId;

      targetEl.setPointerCapture(pointerId);

      const onMove = (ev) => {
        if (ev.pointerId !== pointerId) return;
        const dx = (ev.clientX - startX) / stageRect.width;
        const dy = (ev.clientY - startY) / stageRect.height;

        let x = orig.x;
        let y = orig.y;
        let w = orig.w;
        let h = orig.h;

        if (handle === 'move') {
          x = clamp(orig.x + dx, 0, 1 - orig.w);
          y = clamp(orig.y + dy, 0, 1 - orig.h);
        } else {
          if (handle.includes('w')) {
            const newX = clamp(orig.x + dx, 0, orig.x + orig.w - MIN_NORM_SIZE);
            w = orig.w + (orig.x - newX);
            x = newX;
          }
          if (handle.includes('e')) {
            w = clamp(orig.w + dx, MIN_NORM_SIZE, 1 - orig.x);
          }
          if (handle.includes('n')) {
            const newY = clamp(orig.y + dy, 0, orig.y + orig.h - MIN_NORM_SIZE);
            h = orig.h + (orig.y - newY);
            y = newY;
          }
          if (handle.includes('s')) {
            h = clamp(orig.h + dy, MIN_NORM_SIZE, 1 - orig.y);
          }
        }

        onUpdate({ x, y, w, h });
      };

      const onUp = (ev) => {
        if (ev.pointerId !== pointerId) return;
        try {
          targetEl.releasePointerCapture(pointerId);
        } catch {}
        targetEl.removeEventListener('pointermove', onMove);
        targetEl.removeEventListener('pointerup', onUp);
        targetEl.removeEventListener('pointercancel', onUp);
      };

      targetEl.addEventListener('pointermove', onMove);
      targetEl.addEventListener('pointerup', onUp);
      targetEl.addEventListener('pointercancel', onUp);
    });
  }

  function addMaskShape(type) {
    const offset = (state.draftMasks.length % 5) * 0.03;
    const baseW = type === 'circle' ? 0.14 : 0.24;
    const baseH = type === 'circle' ? 0.14 : 0.10;
    const x = clamp(0.18 + offset, 0, 1 - baseW);
    const y = clamp(0.22 + offset, 0, 1 - baseH);
    const shape = { id: uid('mask'), type, x, y, w: baseW, h: baseH };
    state.draftMasks.push(shape);
    state.selectedMaskId = shape.id;
    renderEditorOverlays();
    scheduleEditorSave();
  }

  async function copyMasksToBatch() {
    await flushEditorSave();
    if (state.images.length <= 1) {
      showToast('Add more screenshots to copy this mask layout.', 'default');
      return;
    }
    const ok = await showConfirm(
      'Copy Masks to Batch?',
      `Apply these ${state.draftMasks.length} mask shape${state.draftMasks.length === 1 ? '' : 's'} and fill style (${state.draftFillMode}) to all ${state.images.length} screenshots? Individual crops will be preserved.`,
      'Copy to All'
    );
    if (!ok) return;

    const count = await MeetDB.applyMasksToAll(state.draftMasks, state.draftFillMode, state.draftFillColor);
    state.images = await MeetDB.getAllImages();
    renderBatchGrid();
    showToast(`Copied masks to ${count} screenshots`, 'success');
  }

  /* --------------------------------------------------------------------------
   * Offscreen Canvas Rendering (Crop + Mask Fill + Pre-processing)
   * ------------------------------------------------------------------------ */

  function samplePerimeterColor(ctx, x, y, w, h, canvasW, canvasH) {
    const samples = [];
    const pad = 4;
    const points = [
      [x - pad, y + h / 2],
      [x + w + pad, y + h / 2],
      [x + w / 2, y - pad],
      [x + w / 2, y + h + pad],
      [x - pad, y - pad],
      [x + w + pad, y - pad],
      [x - pad, y + h + pad],
      [x + w + pad, y + h + pad]
    ];

    for (const [px, py] of points) {
      const cx = clamp(Math.round(px), 0, canvasW - 1);
      const cy = clamp(Math.round(py), 0, canvasH - 1);
      const d = ctx.getImageData(cx, cy, 1, 1).data;
      samples.push([d[0], d[1], d[2]]);
    }

    if (!samples.length) return '#ffffff';
    // Use median per channel to ignore stray text pixels on edges
    const med = (idx) => {
      const arr = samples.map((s) => s[idx]).sort((a, b) => a - b);
      return arr[Math.floor(arr.length / 2)];
    };
    return `rgb(${med(0)}, ${med(1)}, ${med(2)})`;
  }

  function resolveMaskFill(ctx, rec, mx, my, mw, mh, cw, ch) {
    const mode = rec.maskFillMode || 'auto';
    if (mode === 'white') return '#ffffff';
    if (mode === 'dark') return '#202124';
    if (mode === 'custom') return rec.maskFillColor || '#202124';
    return samplePerimeterColor(ctx, mx, my, mw, mh, cw, ch);
  }

  function loadImageFromBlob(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Failed to decode screenshot Blob.'));
      };
      img.src = url;
    });
  }

  async function renderProcessedCanvas(rec, options) {
    const img = await loadImageFromBlob(rec.blob);
    const natW = img.naturalWidth;
    const natH = img.naturalHeight;

    const crop = rec.crop || { x: 0, y: 0, w: 1, h: 1 };
    const sx = clamp(Math.round(crop.x * natW), 0, natW - 1);
    const sy = clamp(Math.round(crop.y * natH), 0, natH - 1);
    const sw = clamp(Math.round(crop.w * natW), 1, natW - sx);
    const sh = clamp(Math.round(crop.h * natH), 1, natH - sy);

    let scale = options.upscale ? 1.5 : 1.0;
    const maxDim = Math.max(sw, sh);
    if (maxDim * scale > MAX_CANVAS_DIM) {
      scale = MAX_CANVAS_DIM / maxDim;
    }

    const cw = Math.max(1, Math.round(sw * scale));
    const ch = Math.max(1, Math.round(sh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    // Draw cropped source image onto offscreen canvas
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);

    // Apply non-destructive mask shapes (coordinates relative to full image, mapped into crop)
    const masks = rec.masks || [];
    for (const m of masks) {
      const mx = (m.x * natW - sx) * scale;
      const my = (m.y * natH - sy) * scale;
      const mw = m.w * natW * scale;
      const mh = m.h * natH * scale;
      if (mx + mw < 0 || my + mh < 0 || mx > cw || my > ch) continue;

      ctx.fillStyle = resolveMaskFill(ctx, rec, mx, my, mw, mh, cw, ch);
      ctx.beginPath();
      if (m.type === 'circle') {
        ctx.ellipse(mx + mw / 2, my + mh / 2, Math.abs(mw / 2), Math.abs(mh / 2), 0, 0, Math.PI * 2);
      } else {
        ctx.rect(mx, my, mw, mh);
      }
      ctx.fill();
    }

    // Optional grayscale / invert / contrast enhancement for OCR accuracy
    if (options.grayscale || options.invert) {
      const imgData = ctx.getImageData(0, 0, cw, ch);
      const data = imgData.data;
      for (let i = 0; i < data.length; i += 4) {
        let r = data[i];
        let g = data[i + 1];
        let b = data[i + 2];

        if (options.grayscale) {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          r = g = b = lum;
        }
        if (options.invert) {
          r = 255 - r;
          g = 255 - g;
          b = 255 - b;
        }
        // Subtle contrast push on grayscale text
        if (options.grayscale) {
          const c = 1.15;
          r = clamp((r - 128) * c + 128, 0, 255);
          g = clamp((g - 128) * c + 128, 0, 255);
          b = clamp((b - 128) * c + 128, 0, 255);
        }
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
      }
      ctx.putImageData(imgData, 0, 0);
    }

    return canvas;
  }

  /* --------------------------------------------------------------------------
   * Name Normalization & Deduplication
   * ------------------------------------------------------------------------ */

  const NOISE_EXACT = new Set([
    'you', 'me', 'host', 'co-host', 'cohost', 'guest', 'presenter', 'organizer',
    'participants', 'people', 'in meeting', 'in the meeting', 'muted', 'unmute',
    'mute', 'ask to unmute', 'more', 'more options', 'invite', 'chat', 'share',
    'share screen', 'leave', 'end', 'search', 'find a participant', 'raise hand',
    'pin', 'unpin', 'spotlight', 'remove', 'waiting room', 'admit', 'admit all',
    'also in the meeting', 'contributors', 'others in the meeting', 'meeting host',
    'meeting host, me', 'presentation'
  ]);

  function normalizeLine(raw) {
    if (!raw) return '';
    let s = raw
      // Remove Unicode emojis, pictographs, dingbats, box drawing, private use icons
      .replace(/[\p{Extended_Pictographic}\uFE0F\u200D\u2500-\u25FF\u2600-\u27BF\uE000-\uF8FF]/gu, ' ')
      // Remove common meeting role badges in parens or brackets
      .replace(/\s*[\(\[]\s*(host|co-?host|me|you|presenter|guest|external|muted|organizer|meeting host|host,\s*me|co-?host,\s*me)\s*[\)\]]\s*/gi, ' ')
      // Strip trailing " (Host, me)" variations already caught, also handle ", me" or ", host"
      .replace(/,\s*(me|you|host|co-?host|presenter)$/i, '')
      // Strip leading/trailing bullets, pipes, underscores, slashes, quotes
      .replace(/^[\s•·\-–—|\\/,:;._~`"'*#+=<>!?\(\)\[\]]+|[\s•·\-–—|\\/,:;._~`"'*#+=<>!?\(\)\[\]]+$/g, '')
      // Collapse multiple spaces
      .replace(/\s+/g, ' ')
      .trim();

    if (!s) return '';
    if (s.length < 2) return '';
    // Ignore timestamps / pure counts
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(s)) return '';
    if (/^participants?\s*\(?\d+\)?$/i.test(s)) return '';
    if (/^\(?\d+\)$/.test(s)) return '';
    // Must contain at least two letters (any script)
    const letters = s.match(/\p{L}/gu);
    if (!letters || letters.length < 2) return '';
    if (NOISE_EXACT.has(s.toLowerCase())) return '';

    return s;
  }

  function extractCleanLines(ocrText) {
    if (!ocrText) return [];
    const lines = ocrText.split(/\r?\n/);
    const out = [];
    for (const raw of lines) {
      const cleaned = normalizeLine(raw);
      if (cleaned) out.push(cleaned);
    }
    return out;
  }

  function dedupeNames(lines) {
    const map = new Map();
    for (const line of lines) {
      const cleaned = line.trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (!map.has(key)) {
        map.set(key, cleaned);
      } else {
        // Prefer mixed/title case over all-lowercase
        const existing = map.get(key);
        if (existing === existing.toLowerCase() && cleaned !== cleaned.toLowerCase()) {
          map.set(key, cleaned);
        }
      }
    }
    return Array.from(map.values());
  }

  function updateNameCount() {
    const lines = el.namesTextarea.value
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const n = lines.length;
    el.nameCountBadge.textContent = `${n} name${n === 1 ? '' : 's'}`;
  }

  function persistNamesText() {
    clearTimeout(state.namesSaveTimer);
    state.namesSaveTimer = setTimeout(() => {
      MeetDB.setMeta('compiledNames', el.namesTextarea.value);
    }, 200);
  }

  function compileFromAllScans() {
    const allLines = [];
    for (const img of state.images) {
      if (Array.isArray(img.lastOcrLines) && img.lastOcrLines.length) {
        allLines.push(...img.lastOcrLines);
      } else if (img.lastOcrText) {
        allLines.push(...extractCleanLines(img.lastOcrText));
      }
    }
    const unique = dedupeNames(allLines);
    el.namesTextarea.value = unique.join('\n');
    updateNameCount();
    MeetDB.setMeta('compiledNames', el.namesTextarea.value);
    showToast(`Compiled ${unique.length} unique name${unique.length === 1 ? '' : 's'}`, 'success');
  }

  /* --------------------------------------------------------------------------
   * Sequential Offline OCR Worker (Single Worker Reused)
   * ------------------------------------------------------------------------ */

  function setProgress(title, pct, sub) {
    el.progressPanel.hidden = false;
    el.progressTitle.textContent = title;
    const clampedPct = clamp(Math.round(pct), 0, 100);
    el.progressPct.textContent = `${clampedPct}%`;
    el.progressBarFill.style.width = `${clampedPct}%`;
    el.progressBarTrack.setAttribute('aria-valuenow', String(clampedPct));
    if (sub !== undefined) el.progressSub.textContent = sub;
  }

  function getOcrOptions() {
    return {
      grayscale: el.optGrayscale.checked,
      upscale: el.optUpscale.checked,
      invert: el.optInvert.checked
    };
  }

  async function runSequentialOcr(targetImages) {
    if (state.isScanning) return;
    if (!targetImages.length) {
      showToast('Upload at least one screenshot first.', 'default');
      return;
    }
    if (typeof Tesseract === 'undefined' || !Tesseract.createWorker) {
      showToast('Tesseract.js failed to load. Check your connection for initial caching.', 'error', 4000);
      return;
    }

    state.isScanning = true;
    state.cancelRequested = false;
    el.bottomScanBtn.disabled = true;
    el.btnScanSingle.disabled = true;
    renderBatchGrid();

    const options = getOcrOptions();
    let worker = null;
    let scannedCount = 0;
    const total = targetImages.length;

    try {
      setProgress('Loading OCR engine…', 2, 'Starting single local Tesseract worker…');

      worker = await Tesseract.createWorker('eng', 1, {
        ...TESSERACT_CONFIG,
        logger: (m) => {
          if (m && typeof m.progress === 'number') {
            const label = m.status || 'Processing…';
            if (label.includes('recognizing')) {
              const overall = ((scannedCount + m.progress) / total) * 100;
              setProgress(`Scanning ${scannedCount + 1} of ${total}`, overall, `Recognizing text… ${Math.round(m.progress * 100)}%`);
            } else {
              el.progressSub.textContent = label;
            }
          }
        }
      });

      // Optimize for sparse/list lines of participant names
      await worker.setParameters({
        tessedit_pageseg_mode: Tesseract.PSM.AUTO
      });

      for (let i = 0; i < total; i++) {
        if (state.cancelRequested) {
          showToast(`Scan canceled after ${scannedCount} of ${total}`, 'default');
          break;
        }
        const rec = targetImages[i];
        setProgress(`Scanning ${i + 1} of ${total}`, (i / total) * 100, `Preparing ${rec.name}…`);

        const canvas = await renderProcessedCanvas(rec, options);
        const { data } = await worker.recognize(canvas);

        // Immediately release canvas backing store for mobile RAM
        canvas.width = 0;
        canvas.height = 0;

        const rawText = (data && data.text) || '';
        const cleanLines = extractCleanLines(rawText);

        const updated = await MeetDB.updateImage(rec.id, {
          lastOcrText: rawText,
          lastOcrLines: cleanLines,
          lastOcrAt: Date.now(),
          status: 'scanned'
        });

        const idx = state.images.findIndex((item) => item.id === rec.id);
        if (idx !== -1) state.images[idx] = updated;

        scannedCount++;
        renderBatchGrid();
        setProgress(`Scanned ${scannedCount} of ${total}`, (scannedCount / total) * 100, `Found ${cleanLines.length} lines in ${rec.name}`);
      }

      if (!state.cancelRequested) {
        // Compile all saved scan results + preserve any manual edits?
        // Merge existing textarea names with newly extracted names and dedupe cleanly.
        const existingManual = el.namesTextarea.value
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        const freshLines = [];
        for (const rec of targetImages) {
          const latest = state.images.find((x) => x.id === rec.id);
          if (latest && Array.isArray(latest.lastOcrLines)) {
            freshLines.push(...latest.lastOcrLines);
          }
        }
        const combined = dedupeNames([...existingManual, ...freshLines]);
        el.namesTextarea.value = combined.join('\n');
        updateNameCount();
        await MeetDB.setMeta('compiledNames', el.namesTextarea.value);
        showToast(`Done! ${combined.length} unique names in list.`, 'success');
      }

      // Refresh SW offline cache status badge after first run
      if (state.swRegistration && state.swRegistration.active) {
        state.swRegistration.active.postMessage({ type: 'GET_CACHE_STATUS' });
      }
    } catch (err) {
      console.error('OCR failed:', err);
      showToast(`OCR error: ${err.message || 'Check network for first-time engine load.'}`, 'error', 4200);
    } finally {
      if (worker) {
        try {
          await worker.terminate();
        } catch {}
      }
      state.isScanning = false;
      state.cancelRequested = false;
      el.bottomScanBtn.disabled = false;
      el.btnScanSingle.disabled = false;
      renderBatchGrid();
      setTimeout(() => {
        if (!state.isScanning) el.progressPanel.hidden = true;
      }, 1200);
    }
  }

  /* --------------------------------------------------------------------------
   * Copy, Sort, Dedupe, Clear Names
   * ------------------------------------------------------------------------ */

  async function copyNameList() {
    const text = el.namesTextarea.value.trim();
    if (!text) {
      showToast('Name list is empty.', 'default');
      return;
    }

    let copied = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      // execCommand fallback for older mobile WebViews / non-clipboard contexts
      const temp = document.createElement('textarea');
      temp.value = text;
      temp.setAttribute('readonly', '');
      temp.style.position = 'fixed';
      temp.style.left = '-9999px';
      document.body.appendChild(temp);
      temp.select();
      temp.setSelectionRange(0, temp.value.length);
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
      temp.remove();
    }

    if (copied) {
      const count = text.split(/\r?\n/).filter((l) => l.trim()).length;
      showToast(`Copied ${count} name${count === 1 ? '' : 's'}!`, 'success');
    } else {
      showToast('Could not copy automatically. Select text to copy.', 'error');
    }
  }

  function sortNamesAZ() {
    const lines = el.namesTextarea.value
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return;
    lines.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    el.namesTextarea.value = lines.join('\n');
    updateNameCount();
    MeetDB.setMeta('compiledNames', el.namesTextarea.value);
    showToast('Sorted A–Z', 'success');
  }

  function dedupeTextareaNames() {
    const lines = el.namesTextarea.value
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return;
    const before = lines.length;
    const unique = dedupeNames(lines);
    const removed = before - unique.length;
    el.namesTextarea.value = unique.join('\n');
    updateNameCount();
    MeetDB.setMeta('compiledNames', el.namesTextarea.value);
    showToast(removed > 0 ? `Removed ${removed} duplicate${removed === 1 ? '' : 's'}` : 'No duplicates found', 'success');
  }

  async function clearNamesList() {
    if (!el.namesTextarea.value.trim()) return;
    const ok = await showConfirm('Clear Names List?', 'Erase all text in the compiled names box? Your screenshots and saved scan results stay safe.', 'Clear');
    if (!ok) return;
    el.namesTextarea.value = '';
    updateNameCount();
    await MeetDB.setMeta('compiledNames', '');
    showToast('Names cleared');
  }

  /* --------------------------------------------------------------------------
   * Event Listeners
   * ------------------------------------------------------------------------ */

  function bindEvents() {
    // Theme toggle
    el.btnThemeToggle.addEventListener('click', async () => {
      const current = document.documentElement.getAttribute('data-theme');
      const next = current === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      await MeetDB.setMeta('theme', next);
    });

    // Offline cache pill
    el.btnOfflineCache.addEventListener('click', triggerOcrCache);

    // Upload triggers
    el.dropzone.addEventListener('click', () => el.fileInput.click());
    el.dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        el.fileInput.click();
      }
    });
    el.bottomAddBtn.addEventListener('click', () => el.fileInput.click());

    el.fileInput.addEventListener('change', (e) => {
      handleFiles(e.target.files);
      el.fileInput.value = '';
    });

    // Drag-and-drop upload
    ['dragenter', 'dragover'].forEach((evt) => {
      el.dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        el.dropzone.classList.add('drag-over');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      el.dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        el.dropzone.classList.remove('drag-over');
      });
    });
    el.dropzone.addEventListener('drop', (e) => {
      if (e.dataTransfer && e.dataTransfer.files) {
        handleFiles(e.dataTransfer.files);
      }
    });

    // Persist OCR toggle options
    [el.optGrayscale, el.optUpscale, el.optInvert].forEach((chk) => {
      chk.addEventListener('change', () => {
        MeetDB.setMeta('ocrOptions', getOcrOptions());
      });
    });

    // Batch actions
    el.btnClearBatch.addEventListener('click', clearBatch);
    el.btnCompileFromScans.addEventListener('click', compileFromAllScans);

    // Bottom bar actions
    el.bottomScanBtn.addEventListener('click', () => {
      const pending = state.images.filter((i) => i.status !== 'scanned');
      runSequentialOcr(pending.length > 0 ? pending : state.images);
    });
    el.bottomCopyBtn.addEventListener('click', copyNameList);

    // Cancel OCR
    el.btnCancelScan.addEventListener('click', () => {
      state.cancelRequested = true;
      el.progressSub.textContent = 'Canceling after current step…';
    });

    // Names utility toolbar
    el.btnCopyList.addEventListener('click', copyNameList);
    el.btnSortNames.addEventListener('click', sortNamesAZ);
    el.btnDedupeNames.addEventListener('click', dedupeTextareaNames);
    el.btnClearNames.addEventListener('click', clearNamesList);
    el.namesTextarea.addEventListener('input', () => {
      updateNameCount();
      persistNamesText();
    });

    // Editor controls
    el.editorCloseBtn.addEventListener('click', closeEditor);
    el.editorDoneBtn.addEventListener('click', closeEditor);
    el.tabModeMask.addEventListener('click', () => setEditorMode('mask'));
    el.tabModeCrop.addEventListener('click', () => setEditorMode('crop'));
    el.btnApplyCropView.addEventListener('click', () => setEditorMode('mask'));

    // Deselect mask when tapping empty stage
    el.masksLayer.addEventListener('pointerdown', (e) => {
      if (e.target === el.masksLayer && state.selectedMaskId) {
        state.selectedMaskId = null;
        renderEditorOverlays();
      }
    });

    // Attach drag + 8-handle resize to crop box
    attachDragResize(
      el.cropBox,
      () => state.draftCrop,
      (next) => {
        state.draftCrop = next;
        positionRectEl(el.cropBox, state.draftCrop);
        scheduleEditorSave();
      }
    );

    el.btnAddRect.addEventListener('click', () => addMaskShape('rect'));
    el.btnAddCircle.addEventListener('click', () => addMaskShape('circle'));
    el.btnDeleteMask.addEventListener('click', () => {
      if (!state.selectedMaskId) return;
      state.draftMasks = state.draftMasks.filter((m) => m.id !== state.selectedMaskId);
      state.selectedMaskId = null;
      renderEditorOverlays();
      scheduleEditorSave();
    });
    el.btnClearMasks.addEventListener('click', async () => {
      if (!state.draftMasks.length) return;
      const ok = await showConfirm('Clear Masks?', 'Remove all mask shapes from this screenshot?', 'Clear');
      if (!ok) return;
      state.draftMasks = [];
      state.selectedMaskId = null;
      renderEditorOverlays();
      scheduleEditorSave();
    });

    // Mask fill color chips
    document.querySelectorAll('.fill-chip[data-fill-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.draftFillMode = btn.dataset.fillMode;
        updateFillChipsUI();
        scheduleEditorSave();
      });
    });
    el.maskCustomColor.addEventListener('input', (e) => {
      state.draftFillColor = e.target.value;
      state.draftFillMode = 'custom';
      updateFillChipsUI();
      scheduleEditorSave();
    });

    el.btnResetCrop.addEventListener('click', () => {
      state.draftCrop = { x: 0, y: 0, w: 1, h: 1 };
      positionRectEl(el.cropBox, state.draftCrop);
      scheduleEditorSave();
      showToast('Crop reset');
    });

    el.btnCopyMasksBatch.addEventListener('click', copyMasksToBatch);

    el.btnScanSingle.addEventListener('click', async () => {
      await flushEditorSave();
      const rec = getEditorRecord();
      if (!rec) return;
      await closeEditor();
      runSequentialOcr([rec]);
    });

    // Close editor on Escape
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !el.editorModal.hidden && el.confirmModal.hidden) {
        closeEditor();
      }
    });
  }

  /* --------------------------------------------------------------------------
   * Initialization
   * ------------------------------------------------------------------------ */

  async function init() {
    bindEvents();

    // Register Service Worker for offline PWA
    registerServiceWorker();

    try {
      await MeetDB.openDB();

      // Load theme preference
      const savedTheme = await MeetDB.getMeta('theme', null);
      if (savedTheme) {
        applyTheme(savedTheme);
      } else {
        const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        applyTheme(prefersDark ? 'dark' : 'light');
      }

      // Load OCR toggles
      const savedOpts = await MeetDB.getMeta('ocrOptions', null);
      if (savedOpts) {
        el.optGrayscale.checked = Boolean(savedOpts.grayscale);
        el.optUpscale.checked = Boolean(savedOpts.upscale);
        el.optInvert.checked = Boolean(savedOpts.invert);
      }

      // Load saved compiled names
      const savedNames = await MeetDB.getMeta('compiledNames', '');
      el.namesTextarea.value = savedNames || '';
      updateNameCount();

      // Load persisted screenshot batch from IndexedDB
      state.images = await MeetDB.getAllImages();
      renderBatchGrid();
      updateStorageSubtitle();
    } catch (err) {
      console.error('Initialization error:', err);
      showToast('IndexedDB unavailable. Check private browsing mode.', 'error', 4000);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
