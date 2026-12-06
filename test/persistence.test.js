import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  restorePhotoRecord,
  isBlobUrl,
  isDataUrl,
} from '../src/utils/mediaManager.js';
import {
  setIndexedDBProvider,
  saveProject,
  getProjectById,
  loadAndRestoreProject,
  deleteProject,
  duplicateProject,
  purgeProjectsOlderThan,
  importProjectBackup,
} from '../src/utils/storage.js';

/**
 * Lightweight in-memory IndexedDB mock supporting stores, put/get/getAll/delete,
 * and async tx.oncomplete semantics for Node integration testing.
 */
function createMockIndexedDB() {
  const stores = new Map();

  function ensureStore(name) {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  }

  function makeReq(executor) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.({ target: req });
      } catch (err) {
        req.error = err;
        req.onerror?.({ target: req });
      }
    });
    return req;
  }

  const db = {
    objectStoreNames: {
      contains: (n) => stores.has(n),
    },
    createObjectStore: (n) => {
      ensureStore(n);
      return { createIndex: () => {} };
    },
    transaction: (storeNames) => {
      const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
      let pending = 0;
      const doneOne = () => {
        pending--;
        if (pending <= 0) {
          queueMicrotask(() => tx.oncomplete?.({ target: tx }));
        }
      };

      return {
        ...tx,
        set oncomplete(fn) { tx.oncomplete = fn; },
        get oncomplete() { return tx.oncomplete; },
        set onerror(fn) { tx.onerror = fn; },
        get onerror() { return tx.onerror; },
        set onabort(fn) { tx.onabort = fn; },
        get onabort() { return tx.onabort; },
        objectStore: (name) => {
          const map = ensureStore(name);
          return {
            put: (val) => {
              pending++;
              return makeReq(() => {
                map.set(val.id, val);
                doneOne();
                return val.id;
              });
            },
            get: (key) => {
              pending++;
              return makeReq(() => {
                const res = map.get(key);
                doneOne();
                return res;
              });
            },
            getAll: () => {
              pending++;
              return makeReq(() => {
                const res = Array.from(map.values());
                doneOne();
                return res;
              });
            },
            delete: (key) => {
              pending++;
              return makeReq(() => {
                map.delete(key);
                doneOne();
                return true;
              });
            },
          };
        },
      };
    },
  };

  return {
    _stores: stores,
    open: () => {
      const req = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        req.onupgradeneeded?.({ target: req });
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
}

describe('Phase 1 Persistence & Media Restoration Regression Tests', () => {
  let origCreateObjectURL;
  let origRevokeObjectURL;
  let mockIdb;
  let urlSeq = 0;
  let revokedSet;

  beforeEach(() => {
    urlSeq = 0;
    revokedSet = new Set();
    origCreateObjectURL = URL.createObjectURL;
    origRevokeObjectURL = URL.revokeObjectURL;

    URL.createObjectURL = (blob) => `blob:mock-runtime/${++urlSeq}-${blob.size}`;
    URL.revokeObjectURL = (u) => revokedSet.add(u);

    mockIdb = createMockIndexedDB();
    setIndexedDBProvider(mockIdb);
  });

  afterEach(() => {
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
    setIndexedDBProvider(null);
  });

  it('detects stale blob: URLs without Blob backup and restores Blob-backed photos across reload', async () => {
    // 1. Legacy broken record with expired blob: URL and no Blob
    const staleRes = await restorePhotoRecord({
      id: 'p_stale',
      dataUrl: 'blob:http://localhost:3000/dead-uuid-1234',
    });
    assert.equal(staleRes.isMissingMedia, true);
    assert.equal(staleRes.dataUrl, null);

    // 2. Self-contained data URL stays valid
    const dataRes = await restorePhotoRecord({
      id: 'p_data',
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });
    assert.equal(dataRes.isMissingMedia, false);
    assert.equal(isDataUrl(dataRes.dataUrl), true);

    // 3. Blob-backed photo gets a brand-new runtime blob: URL
    const sampleBlob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' });
    const blobRes = await restorePhotoRecord({
      id: 'p_blob',
      blob: sampleBlob,
      dataUrl: 'blob:http://localhost:3000/old-expired-url',
    });
    assert.equal(blobRes.isMissingMedia, false);
    assert.equal(isBlobUrl(blobRes.dataUrl), true);
    assert.notEqual(blobRes.dataUrl, 'blob:http://localhost:3000/old-expired-url');
  });

  it('persists full project state, strips dead blob: URLs, restores Blobs + video + customTemplate on reload', async () => {
    const photoBlob1 = new Blob([new Uint8Array([10, 20, 30])], { type: 'image/jpeg' });
    const photoBlob2 = new Blob([new Uint8Array([40, 50, 60, 70])], { type: 'image/jpeg' });
    const videoBlob = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6])], { type: 'video/mp4' });

    const saved = await saveProject({
      title: 'Wedding Session 01',
      photos: [
        { id: 'ph1', slotIndex: 0, blob: photoBlob1, dataUrl: 'blob:ephemeral-1', width: 1920, height: 1080 },
        { id: 'ph2', slotIndex: 1, blob: photoBlob2, dataUrl: 'blob:ephemeral-2', width: 1920, height: 1080 },
      ],
      captureCount: 2,
      templateId: 'custom_999',
      customTemplate: {
        id: 'custom_999',
        name: 'Custom Wedding Frame',
        slotCount: 2,
        baseWidth: 1200,
        baseHeight: 2400,
        cutouts: [{ index: 0, x: 50, y: 50, width: 1100, height: 900 }],
      },
      paperColor: '#fbf8ef',
      paperPattern: 'dots',
      filterId: 'peach-blossom',
      filterIntensity: 75,
      adjustments: { softGlow: 40, exposure: 10 },
      photoTransforms: { 0: { zoom: 1.4, panX: 0.2, panY: -0.1, rotate: 90, mirror: true } },
      borders: { width: 8, color: '#ffffff', radius: 20 },
      stickers: [{ id: 'st1', type: 'heart', x: 0.5, y: 0.5 }],
      texts: [{ id: 'tx1', text: 'MARCO & BEA', y: 0.9 }],
      sessionVideo: { blob: videoBlob, ext: 'mp4', mimeType: 'video/mp4', width: 1920, height: 1080, durationSec: 5 },
    });

    // Verify raw IndexedDB record NEVER stores ephemeral blob: string
    const rawFromDb = await getProjectById(saved.id);
    assert.equal(rawFromDb.photos[0].dataUrl, null);
    assert.ok(rawFromDb.photos[0].mediaBlobId);
    assert.ok(rawFromDb.sessionVideoMeta?.mediaBlobId);

    // Simulate reload restoration
    const restored = await loadAndRestoreProject(saved.id, 'test-reload');
    assert.equal(restored.hasMissingMedia, false);
    assert.equal(restored.photos.length, 2);
    assert.equal(isBlobUrl(restored.photos[0].dataUrl), true);
    assert.equal(restored.photos[0].blob.size, 3);
    assert.equal(restored.photos[1].blob.size, 4);
    assert.equal(restored.filterId, 'peach-blossom');
    assert.equal(restored.filterIntensity, 75);
    assert.equal(restored.adjustments.softGlow, 40);
    assert.equal(restored.photoTransforms[0].rotate, 90);
    assert.equal(restored.customTemplate.name, 'Custom Wedding Frame');
    assert.ok(restored.sessionVideo);
    assert.equal(restored.sessionVideo.blob.size, 6);
    assert.equal(isBlobUrl(restored.sessionVideo.url), true);
  });

  it('garbage-collects orphaned mediaBlobs only when no duplicate project references them', async () => {
    const b1 = new Blob([new Uint8Array([9, 8, 7])], { type: 'image/jpeg' });
    const p1 = await saveProject({
      title: 'Original',
      photos: [{ id: 'shared_ph', blob: b1, dataUrl: 'blob:tmp' }],
    });
    const p2 = await duplicateProject(p1.id);

    const mediaMap = mockIdb._stores.get('mediaBlobs');
    assert.equal(mediaMap.size, 1);

    // Deleting p1 must keep shared mediaBlob because p2 still references it
    await deleteProject(p1.id);
    assert.equal(mediaMap.size, 1);

    // Deleting p2 must now remove orphaned mediaBlob
    await deleteProject(p2.id);
    assert.equal(mediaMap.size, 0);
  });

  it('validates backup import and purges expired non-favorite projects', async () => {
    await assert.rejects(
      () => importProjectBackup({ format: 'wrong' }),
      /Invalid RetroBooth project backup/
    );

    const b = new Blob([new Uint8Array([1, 2])], { type: 'image/jpeg' });
    const oldDate = Date.now() - 45 * 24 * 60 * 60 * 1000;
    const oldProj = await saveProject({ title: 'Old', createdAt: oldDate, captureTimestamp: oldDate, photos: [{ id: 'oldp', blob: b }] });
    const favProj = await saveProject({ title: 'Fav', createdAt: oldDate, captureTimestamp: oldDate, isFavorite: true, photos: [{ id: 'favp', blob: b }] });

    const removed = await purgeProjectsOlderThan(30, { keepFavorites: true });
    assert.equal(removed, 1);
    assert.equal(await getProjectById(oldProj.id), null);
    assert.ok(await getProjectById(favProj.id));
  });
});
