/* MeetNames OCR - IndexedDB Persistence Layer (no localStorage for images) */
'use strict';

window.MeetDB = (() => {
  const DB_NAME = 'MeetNamesOCR_DB';
  const DB_VERSION = 1;
  const STORE_IMAGES = 'images';
  const STORE_META = 'meta';

  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('IndexedDB is not supported in this browser.'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_IMAGES)) {
          const store = db.createObjectStore(STORE_IMAGES, { keyPath: 'id' });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };

      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB.'));
    });
    return dbPromise;
  }

  function reqToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB request failed.'));
    });
  }

  async function addImage(record) {
    const db = await openDB();
    const tx = db.transaction(STORE_IMAGES, 'readwrite');
    await reqToPromise(tx.objectStore(STORE_IMAGES).put(record));
    return record;
  }

  async function addImages(records) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGES, 'readwrite');
      const store = tx.objectStore(STORE_IMAGES);
      for (const rec of records) {
        store.put(rec);
      }
      tx.oncomplete = () => resolve(records);
      tx.onerror = () => reject(tx.error || new Error('Failed to save images.'));
      tx.onabort = () => reject(tx.error || new Error('Image batch transaction aborted.'));
    });
  }

  async function getAllImages() {
    const db = await openDB();
    const tx = db.transaction(STORE_IMAGES, 'readonly');
    const items = await reqToPromise(tx.objectStore(STORE_IMAGES).getAll());
    return items.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  async function getImage(id) {
    const db = await openDB();
    const tx = db.transaction(STORE_IMAGES, 'readonly');
    return reqToPromise(tx.objectStore(STORE_IMAGES).get(id));
  }

  async function updateImage(id, patch) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGES, 'readwrite');
      const store = tx.objectStore(STORE_IMAGES);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result;
        if (!existing) {
          reject(new Error(`Image ${id} not found.`));
          return;
        }
        const updated = { ...existing, ...patch };
        store.put(updated);
        tx.oncomplete = () => resolve(updated);
      };
      getReq.onerror = () => reject(getReq.error);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function deleteImage(id) {
    const db = await openDB();
    const tx = db.transaction(STORE_IMAGES, 'readwrite');
    await reqToPromise(tx.objectStore(STORE_IMAGES).delete(id));
  }

  async function clearImages() {
    const db = await openDB();
    const tx = db.transaction(STORE_IMAGES, 'readwrite');
    await reqToPromise(tx.objectStore(STORE_IMAGES).clear());
  }

  async function applyMasksToAll(masks, maskFillMode, maskFillColor) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGES, 'readwrite');
      const store = tx.objectStore(STORE_IMAGES);
      const getAllReq = store.getAll();
      let updatedCount = 0;

      getAllReq.onsuccess = () => {
        const all = getAllReq.result || [];
        for (const item of all) {
          // Deep clone masks with natural pixel coordinates recomputed per image
          const clonedMasks = masks.map((m) => ({
            id: m.id,
            type: m.type,
            x: m.x,
            y: m.y,
            w: m.w,
            h: m.h,
            px: {
              x: Math.round(m.x * (item.width || 1)),
              y: Math.round(m.y * (item.height || 1)),
              w: Math.round(m.w * (item.width || 1)),
              h: Math.round(m.h * (item.height || 1))
            }
          }));
          item.masks = clonedMasks;
          item.maskFillMode = maskFillMode;
          item.maskFillColor = maskFillColor;
          store.put(item);
          updatedCount++;
        }
      };

      getAllReq.onerror = () => reject(getAllReq.error);
      tx.oncomplete = () => resolve(updatedCount);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getMeta(key, fallback = null) {
    const db = await openDB();
    const tx = db.transaction(STORE_META, 'readonly');
    const row = await reqToPromise(tx.objectStore(STORE_META).get(key));
    return row ? row.value : fallback;
  }

  async function setMeta(key, value) {
    const db = await openDB();
    const tx = db.transaction(STORE_META, 'readwrite');
    await reqToPromise(tx.objectStore(STORE_META).put({ key, value }));
  }

  async function getStorageEstimate() {
    if (navigator.storage && navigator.storage.estimate) {
      try {
        return await navigator.storage.estimate();
      } catch {
        return null;
      }
    }
    return null;
  }

  return {
    openDB,
    addImage,
    addImages,
    getAllImages,
    getImage,
    updateImage,
    deleteImage,
    clearImages,
    applyMasksToAll,
    getMeta,
    setMeta,
    getStorageEstimate
  };
})();
