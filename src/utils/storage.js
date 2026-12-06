/**
 * Client-Side IndexedDB Storage Manager for RetroBooth Studio (Schema v3).
 * Ensures durable binary Blob storage in `mediaBlobs`, atomic `tx.oncomplete` guarantees,
 * complete project reconstruction, custom template snapshots, optional live video persistence,
 * project backup/import, and commercial event stores (bookings, printJobs, guestbook).
 */

import {
  isDataUrl,
  restoreProjectMedia,
  blobToDataUrl,
  dataUrlToBlob,
} from './mediaManager.js';

export const DB_NAME = 'RetroBoothDB';
export const DB_VERSION = 3;
export const SCHEMA_VERSION = 3;

const STORE_PROJECTS = 'projects';
const STORE_TEMPLATES = 'customTemplates';
const STORE_MEDIA = 'mediaBlobs';
const STORE_BOOKINGS = 'bookings';
const STORE_PRINT_JOBS = 'printJobs';
const STORE_GUESTBOOK = 'guestbook';

let customIndexedDB = null;

/**
 * Allows injecting a mock IndexedDB factory in automated tests.
 */
export function setIndexedDBProvider(provider) {
  customIndexedDB = provider;
}

function getIndexedDB() {
  if (customIndexedDB) return customIndexedDB;
  if (typeof window !== 'undefined' && window.indexedDB) return window.indexedDB;
  if (typeof globalThis !== 'undefined' && globalThis.indexedDB) return globalThis.indexedDB;
  return null;
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const idb = getIndexedDB();
    if (!idb) {
      reject(new Error('IndexedDB is not supported in this browser environment.'));
      return;
    }

    const request = idb.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (e) => {
      const db = e.target.result;

      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        const projectStore = db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        projectStore.createIndex('createdAt', 'createdAt', { unique: false });
        projectStore.createIndex('isFavorite', 'isFavorite', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_TEMPLATES)) {
        const templateStore = db.createObjectStore(STORE_TEMPLATES, { keyPath: 'id' });
        templateStore.createIndex('createdAt', 'createdAt', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORE_BOOKINGS)) {
        const bookingStore = db.createObjectStore(STORE_BOOKINGS, { keyPath: 'id' });
        bookingStore.createIndex('eventDate', 'eventDate', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_PRINT_JOBS)) {
        const printStore = db.createObjectStore(STORE_PRINT_JOBS, { keyPath: 'id' });
        printStore.createIndex('createdAt', 'createdAt', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_GUESTBOOK)) {
        const guestStore = db.createObjectStore(STORE_GUESTBOOK, { keyPath: 'id' });
        guestStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };

    request.onsuccess = (e) => resolve(e.target.result);
    request.onerror = (e) => reject(e.target.error || new Error('Failed to open IndexedDB database.'));
  });
}

function runWriteTransaction(db, storeNames, executor) {
  return new Promise((resolve, reject) => {
    let resultValue;
    const tx = db.transaction(storeNames, 'readwrite');

    tx.oncomplete = () => resolve(resultValue);
    tx.onerror = () => {
      const err = tx.error;
      if (err?.name === 'QuotaExceededError') {
        reject(new Error('Storage quota exceeded. Delete older sessions or disable video saving to free space.'));
      } else {
        reject(err || new Error('IndexedDB write transaction failed.'));
      }
    };
    tx.onabort = () => {
      const err = tx.error;
      if (err?.name === 'QuotaExceededError') {
        reject(new Error('Storage quota exceeded. Please delete older projects or uncheck saving live video.'));
      } else {
        reject(err || new Error('IndexedDB transaction aborted.'));
      }
    };

    try {
      executor(tx, (val) => {
        resultValue = val;
      });
    } catch (execErr) {
      try { tx.abort(); } catch (e) {}
      reject(execErr);
    }
  });
}

/**
 * Save binary blob to dedicated mediaBlobs store (waits for transaction commit).
 */
export async function saveMediaBlob(id, blob, meta = {}) {
  if (!blob) return null;
  const db = await openDatabase();
  return runWriteTransaction(db, STORE_MEDIA, (tx, setResult) => {
    const store = tx.objectStore(STORE_MEDIA);
    store.put({
      id,
      blob,
      mimeType: blob.type || meta.mimeType || 'application/octet-stream',
      sizeBytes: blob.size || 0,
      createdAt: Date.now(),
    });
    setResult(id);
  });
}

/**
 * Retrieve binary blob by ID.
 */
export async function getMediaBlob(id) {
  if (!id) return null;
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const store = tx.objectStore(STORE_MEDIA);
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result?.blob || null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('getMediaBlob warning:', err);
    return null;
  }
}

/**
 * Normalizes and validates a restored project structure for safe hydration.
 */
export function validateAndNormalizeProject(raw) {
  if (!raw || typeof raw !== 'object') return null;

  return {
    schemaVersion: raw.schemaVersion || 1,
    id: raw.id || `proj_${Date.now()}`,
    title: raw.title || 'Untitled Photobooth Session',
    createdAt: raw.createdAt || Date.now(),
    updatedAt: raw.updatedAt || raw.createdAt || Date.now(),
    captureTimestamp: raw.captureTimestamp || raw.createdAt || Date.now(),
    isFavorite: Boolean(raw.isFavorite),
    thumbnailDataUrl: isDataUrl(raw.thumbnailDataUrl) ? raw.thumbnailDataUrl : null,
    photos: Array.isArray(raw.photos) ? raw.photos : [],
    captureCount: Number(raw.captureCount) || (Array.isArray(raw.photos) ? raw.photos.length : 4) || 4,
    templateId: raw.templateId || 'denim',
    customTemplate: raw.customTemplate || null,
    paperColor: raw.paperColor || '#ffffff',
    paperPattern: raw.paperPattern || 'none',
    filterId: raw.filterId || 'clean-original',
    filterIntensity: raw.filterIntensity ?? 100,
    adjustments: raw.adjustments && typeof raw.adjustments === 'object' ? raw.adjustments : {},
    photoTransforms: raw.photoTransforms && typeof raw.photoTransforms === 'object' ? raw.photoTransforms : {},
    borders: raw.borders && typeof raw.borders === 'object'
      ? { width: raw.borders.width ?? 0, color: raw.borders.color || '#ffffff', radius: raw.borders.radius ?? 14 }
      : { width: 0, color: '#ffffff', radius: 14 },
    stickers: Array.isArray(raw.stickers) ? raw.stickers : [],
    texts: Array.isArray(raw.texts) ? raw.texts : [],
    eventMeta: raw.eventMeta && typeof raw.eventMeta === 'object' ? raw.eventMeta : null,
    sessionVideoMeta: raw.sessionVideoMeta || null,
  };
}

/**
 * Save or update a project session atomically with durable Blob storage.
 * Strips ephemeral `blob:` URLs before saving so saved records never depend on expired URLs.
 */
export async function saveProject(project, options = {}) {
  const { includeSessionVideo = true } = options;
  const db = await openDatabase();

  const projectId = project.id || `proj_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  // Collect photo media blobs cleanly without storing ephemeral blob: strings
  const blobsToStore = [];
  const serializedPhotos = (project.photos || []).map((photo, idx) => {
    if (!photo) return null;

    const photoId = photo.id || `photo_${Date.now()}_${idx}`;
    const hasBlob = photo.blob && typeof photo.blob === 'object' && photo.blob.size > 0;
    const mediaBlobId = hasBlob ? (photo.mediaBlobId || `media_${photoId}`) : (photo.mediaBlobId || null);

    if (hasBlob) {
      blobsToStore.push({ id: mediaBlobId, blob: photo.blob });
    }

    // IMPORTANT: Never persist temporary blob: URLs; only preserve true data: URLs when no Blob exists
    const durableDataUrl = !hasBlob && isDataUrl(photo.dataUrl) ? photo.dataUrl : null;

    return {
      id: photoId,
      slotIndex: photo.slotIndex ?? idx,
      mediaBlobId,
      dataUrl: durableDataUrl,
      width: photo.width || 1920,
      height: photo.height || 1080,
      mimeType: photo.mimeType || photo.blob?.type || 'image/jpeg',
      captureMethod: photo.captureMethod || 'canvas-frame',
      timestamp: photo.timestamp || Date.now(),
    };
  });

  // Optional live session video persistence
  let sessionVideoMeta = project.sessionVideoMeta || null;
  if (includeSessionVideo && project.sessionVideo?.blob && project.sessionVideo.blob.size > 0) {
    const videoMediaId = project.sessionVideo.mediaBlobId || `media_video_${projectId}`;
    blobsToStore.push({ id: videoMediaId, blob: project.sessionVideo.blob });
    sessionVideoMeta = {
      mediaBlobId: videoMediaId,
      ext: project.sessionVideo.ext || 'mp4',
      mimeType: project.sessionVideo.mimeType || project.sessionVideo.blob.type || 'video/mp4',
      width: project.sessionVideo.width || 1280,
      height: project.sessionVideo.height || 720,
      durationSec: project.sessionVideo.durationSec || 0,
      sizeBytes: project.sessionVideo.blob.size,
    };
  }

  // Deep clone customTemplate snapshot so project survives deletion of template library entry
  const customTemplateSnapshot = project.customTemplate
    ? JSON.parse(JSON.stringify(project.customTemplate))
    : null;

  const record = {
    schemaVersion: SCHEMA_VERSION,
    id: projectId,
    title: project.title || `Photobooth Session ${new Date().toLocaleDateString()}`,
    createdAt: project.createdAt || Date.now(),
    updatedAt: Date.now(),
    captureTimestamp: project.captureTimestamp || project.createdAt || Date.now(),
    isFavorite: Boolean(project.isFavorite),
    thumbnailDataUrl: isDataUrl(project.thumbnailDataUrl) ? project.thumbnailDataUrl : null,
    photos: serializedPhotos,
    captureCount: project.captureCount || serializedPhotos.filter(Boolean).length || serializedPhotos.length || 4,
    templateId: project.templateId || 'denim',
    customTemplate: customTemplateSnapshot,
    paperColor: project.paperColor || '#ffffff',
    paperPattern: project.paperPattern || 'none',
    filterId: project.filterId || 'clean-original',
    filterIntensity: project.filterIntensity ?? 100,
    adjustments: project.adjustments || {},
    photoTransforms: project.photoTransforms || {},
    stickers: project.stickers || [],
    texts: project.texts || [],
    borders: project.borders || { width: 0, color: '#ffffff', radius: 14 },
    eventMeta: project.eventMeta || null,
    sessionVideoMeta,
  };

  return runWriteTransaction(db, [STORE_PROJECTS, STORE_MEDIA], (tx, setResult) => {
    const mediaStore = tx.objectStore(STORE_MEDIA);
    for (const item of blobsToStore) {
      mediaStore.put({
        id: item.id,
        blob: item.blob,
        mimeType: item.blob.type || 'application/octet-stream',
        sizeBytes: item.blob.size || 0,
        createdAt: Date.now(),
      });
    }

    const projectStore = tx.objectStore(STORE_PROJECTS);
    projectStore.put(record);
    setResult(record);
  });
}

/**
 * Retrieve all saved projects ordered by updatedAt desc (metadata + serialized photos).
 */
export async function getAllProjects() {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const store = tx.objectStore(STORE_PROJECTS);
      const req = store.getAll();

      req.onsuccess = () => {
        const items = (req.result || [])
          .map(validateAndNormalizeProject)
          .filter(Boolean)
          .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
        resolve(items);
      };
      req.onerror = (err) => reject(err);
    });
  } catch (err) {
    console.warn('getAllProjects caught error:', err);
    return [];
  }
}

/**
 * Retrieve raw project record by ID.
 */
export async function getProjectById(id) {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const store = tx.objectStore(STORE_PROJECTS);
      const req = store.get(id);

      req.onsuccess = () => resolve(validateAndNormalizeProject(req.result));
      req.onerror = (err) => reject(err);
    });
  } catch (err) {
    console.warn('getProjectById error:', err);
    return null;
  }
}

/**
 * Loads a project and restores all binary Blobs into fresh runtime Object URLs.
 * Use this whenever opening a saved project into Editor, Gallery export, or Print.
 */
export async function loadAndRestoreProject(id, owner = 'active-project') {
  const raw = await getProjectById(id);
  if (!raw) return null;
  return restoreProjectMedia(raw, {
    fetchMediaBlob: getMediaBlob,
    owner,
  });
}

/**
 * Deletes a project and garbage-collects orphaned mediaBlobs no longer referenced by any remaining project.
 */
export async function deleteProject(id) {
  try {
    const db = await openDatabase();
    const allProjects = await getAllProjects();
    const target = allProjects.find((p) => p.id === id);

    // Compute media IDs still used by remaining projects
    const remainingMediaIds = new Set();
    for (const p of allProjects) {
      if (p.id === id) continue;
      for (const ph of p.photos || []) {
        if (ph?.mediaBlobId) remainingMediaIds.add(ph.mediaBlobId);
      }
      if (p.sessionVideoMeta?.mediaBlobId) {
        remainingMediaIds.add(p.sessionVideoMeta.mediaBlobId);
      }
    }

    const orphanMediaIds = [];
    if (target) {
      for (const ph of target.photos || []) {
        if (ph?.mediaBlobId && !remainingMediaIds.has(ph.mediaBlobId)) {
          orphanMediaIds.push(ph.mediaBlobId);
        }
      }
      if (target.sessionVideoMeta?.mediaBlobId && !remainingMediaIds.has(target.sessionVideoMeta.mediaBlobId)) {
        orphanMediaIds.push(target.sessionVideoMeta.mediaBlobId);
      }
    }

    return runWriteTransaction(db, [STORE_PROJECTS, STORE_MEDIA], (tx, setResult) => {
      tx.objectStore(STORE_PROJECTS).delete(id);
      const mediaStore = tx.objectStore(STORE_MEDIA);
      for (const mId of orphanMediaIds) {
        mediaStore.delete(mId);
      }
      setResult(true);
    });
  } catch (err) {
    console.warn('deleteProject error:', err);
    return false;
  }
}

/**
 * Toggle favorite status (preserving all existing blobs & metadata).
 */
export async function toggleFavoriteProject(id) {
  try {
    const project = await getProjectById(id);
    if (!project) return null;
    project.isFavorite = !project.isFavorite;
    return await saveProject(project, { includeSessionVideo: false });
  } catch (e) {
    return null;
  }
}

/**
 * Rename project.
 */
export async function renameProject(id, newTitle) {
  try {
    const project = await getProjectById(id);
    if (!project) return null;
    project.title = newTitle;
    return await saveProject(project, { includeSessionVideo: false });
  } catch (e) {
    return null;
  }
}

/**
 * Duplicate an existing project cleanly (assigns fresh ID; safely shares or references durable blobs).
 */
export async function duplicateProject(id) {
  try {
    const project = await getProjectById(id);
    if (!project) return null;
    const dup = {
      ...project,
      id: `proj_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: `${project.title} (Copy)`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    return await saveProject(dup, { includeSessionVideo: false });
  } catch (e) {
    return null;
  }
}

/**
 * Export a portable JSON backup of a project (converting binary blobs to self-contained base64 Data URLs).
 */
export async function exportProjectBackup(id) {
  const restored = await loadAndRestoreProject(id, 'backup-export');
  if (!restored) throw new Error('Project not found for backup.');

  const embeddedPhotos = await Promise.all(
    (restored.photos || []).map(async (p) => {
      if (!p) return null;
      let embeddedDataUrl = isDataUrl(p.dataUrl) ? p.dataUrl : null;
      if (!embeddedDataUrl && p.blob) {
        embeddedDataUrl = await blobToDataUrl(p.blob);
      }
      return {
        id: p.id,
        slotIndex: p.slotIndex,
        dataUrl: embeddedDataUrl,
        width: p.width,
        height: p.height,
        mimeType: p.mimeType,
        captureMethod: p.captureMethod,
        timestamp: p.timestamp,
      };
    })
  );

  const backupPayload = {
    format: 'retrobooth-project-backup',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: Date.now(),
    project: {
      ...restored,
      photos: embeddedPhotos,
      sessionVideo: null, // keep backup file portable & lightweight
      sessionVideoMeta: null,
    },
  };

  return backupPayload;
}

/**
 * Import and validate a JSON backup bundle, turning embedded Data URLs back into binary Blobs in IndexedDB.
 */
export async function importProjectBackup(payload) {
  if (!payload || payload.format !== 'retrobooth-project-backup' || !payload.project) {
    throw new Error('Invalid RetroBooth project backup file.');
  }

  const normalized = validateAndNormalizeProject(payload.project);
  if (!normalized) {
    throw new Error('Backup contains corrupt or unreadable project metadata.');
  }

  // Generate fresh project ID so existing projects are not accidentally overwritten
  const newId = `proj_imp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const hydratedPhotos = (normalized.photos || []).map((p, idx) => {
    if (!p) return null;
    const blob = isDataUrl(p.dataUrl) ? dataUrlToBlob(p.dataUrl) : null;
    return {
      ...p,
      id: `photo_imp_${Date.now()}_${idx}`,
      mediaBlobId: blob ? `media_${newId}_${idx}` : null,
      blob,
      dataUrl: blob ? null : p.dataUrl,
    };
  });

  return await saveProject({
    ...normalized,
    id: newId,
    title: `${normalized.title} (Imported)`,
    photos: hydratedPhotos,
    createdAt: Date.now(),
  }, { includeSessionVideo: false });
}

/**
 * Save custom user template (waits for transaction commit).
 */
export async function saveCustomTemplate(template) {
  const db = await openDatabase();
  const record = {
    ...template,
    id: template.id || `custom_tpl_${Date.now()}`,
    createdAt: template.createdAt || Date.now(),
  };
  return runWriteTransaction(db, STORE_TEMPLATES, (tx, setResult) => {
    tx.objectStore(STORE_TEMPLATES).put(record);
    setResult(record);
  });
}

/**
 * Get all custom templates.
 */
export async function getAllCustomTemplates() {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_TEMPLATES, 'readonly');
      const store = tx.objectStore(STORE_TEMPLATES);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = (err) => reject(err);
    });
  } catch (err) {
    console.warn('getAllCustomTemplates error:', err);
    return [];
  }
}

/**
 * Delete custom template.
 */
export async function deleteCustomTemplate(id) {
  try {
    const db = await openDatabase();
    return runWriteTransaction(db, STORE_TEMPLATES, (tx, setResult) => {
      tx.objectStore(STORE_TEMPLATES).delete(id);
      setResult(true);
    });
  } catch (err) {
    return false;
  }
}

/**
 * Generic IndexedDB helpers for Bookings, Print Jobs, and Guestbook stores.
 */
export async function putStoreRecord(storeName, record) {
  const db = await openDatabase();
  return runWriteTransaction(db, storeName, (tx, setResult) => {
    tx.objectStore(storeName).put(record);
    setResult(record);
  });
}

export async function getAllStoreRecords(storeName) {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = (err) => reject(err);
    });
  } catch (err) {
    console.warn(`getAllStoreRecords(${storeName}) warning:`, err);
    return [];
  }
}

export async function deleteStoreRecord(storeName, id) {
  try {
    const db = await openDatabase();
    return runWriteTransaction(db, storeName, (tx, setResult) => {
      tx.objectStore(storeName).delete(id);
      setResult(true);
    });
  } catch (err) {
    return false;
  }
}

/**
 * Retention purge utility: removes projects older than N days (excluding favorites unless forced).
 */
export async function purgeProjectsOlderThan(days, { keepFavorites = true } = {}) {
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const all = await getAllProjects();
  let removed = 0;
  for (const p of all) {
    if (keepFavorites && p.isFavorite) continue;
    const ts = p.captureTimestamp || p.createdAt || 0;
    if (ts > 0 && ts < cutoff) {
      const ok = await deleteProject(p.id);
      if (ok) removed++;
    }
  }
  return removed;
}

/**
 * Estimate storage usage in MB.
 */
export async function getStorageEstimate() {
  try {
    if (typeof navigator !== 'undefined' && navigator?.storage?.estimate) {
      const estimate = await navigator.storage.estimate();
      return {
        usageMb: estimate.usage ? (estimate.usage / (1024 * 1024)).toFixed(1) : '0',
        quotaMb: estimate.quota ? (estimate.quota / (1024 * 1024)).toFixed(0) : '0',
        percentUsed: estimate.quota ? Math.round((estimate.usage / estimate.quota) * 100) : 0,
      };
    }
  } catch (e) {}
  return { usageMb: '0', quotaMb: '0', percentUsed: 0 };
}
