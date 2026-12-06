/**
 * Centralized Media Restoration, Object URL Lifecycle, and Validation Manager.
 * Prevents stale blob: URLs after page reload, eliminates premature revocations,
 * and ensures bounded memory usage during continuous photobooth operation.
 */

const trackedUrls = new Map(); // url -> { owner: string, createdAt: number }
const decodedImageCache = new Map(); // cacheKey -> HTMLImageElement
const MAX_IMAGE_CACHE_SIZE = 48;

/**
 * Checks whether a URL string is a temporary browser blob: URL.
 */
export function isBlobUrl(url) {
  return typeof url === 'string' && url.startsWith('blob:');
}

/**
 * Checks whether a URL string is a persistent self-contained data: URL.
 */
export function isDataUrl(url) {
  return typeof url === 'string' && url.startsWith('data:');
}

/**
 * Creates a tracked object URL owned by a logical scope.
 */
export function createTrackedObjectUrl(blob, owner = 'app') {
  if (!blob || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  const url = URL.createObjectURL(blob);
  trackedUrls.set(url, { owner, createdAt: Date.now() });
  return url;
}

/**
 * Safely revokes a tracked or standalone blob URL and evicts it from decoded cache.
 */
export function revokeTrackedUrl(url) {
  if (!url || !isBlobUrl(url)) return;
  trackedUrls.delete(url);
  decodedImageCache.delete(url);
  try {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  } catch (e) {
    console.warn('revokeTrackedUrl warning:', e);
  }
}

/**
 * Revokes all tracked object URLs belonging to a specific owner scope.
 */
export function revokeOwnedUrls(owner) {
  if (!owner) return;
  for (const [url, meta] of Array.from(trackedUrls.entries())) {
    if (meta.owner === owner) {
      revokeTrackedUrl(url);
    }
  }
}

/**
 * Returns tracked URL diagnostics (useful for memory leak tests and operator monitoring).
 */
export function getTrackedUrlStats() {
  const byOwner = {};
  for (const { owner } of trackedUrls.values()) {
    byOwner[owner] = (byOwner[owner] || 0) + 1;
  }
  return {
    totalTrackedUrls: trackedUrls.size,
    decodedCacheSize: decodedImageCache.size,
    byOwner,
  };
}

/**
 * Converts a Blob into a durable base64 Data URL (for JSON project backup export).
 */
export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    if (!blob) {
      resolve(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Failed to read blob as data URL.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Converts a base64 Data URL back into a binary Blob (for JSON backup import).
 */
export function dataUrlToBlob(dataUrl) {
  if (!isDataUrl(dataUrl)) return null;
  const parts = dataUrl.split(',');
  const mime = parts[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
  const binary = atob(parts[1]);
  const len = binary.length;
  const u8 = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    u8[i] = binary.charCodeAt(i);
  }
  return new Blob([u8], { type: mime });
}

/**
 * Restores a single persisted photo record into a usable runtime photo object.
 * - Never relies on persisted dead blob: strings.
 * - Prefers durable Blob (`blob` or fetched via `fetchMediaBlob(mediaBlobId)`) -> fresh object URL.
 * - Falls back to valid `data:image/...` URLs.
 * - Marks genuinely corrupted/unrecoverable items cleanly with `isMissingMedia: true`.
 */
export async function restorePhotoRecord(photoRecord, { fetchMediaBlob = null, owner = 'restored-project' } = {}) {
  if (!photoRecord) return null;

  let blob = photoRecord.blob || null;
  if (!blob && photoRecord.mediaBlobId && typeof fetchMediaBlob === 'function') {
    try {
      blob = await fetchMediaBlob(photoRecord.mediaBlobId);
    } catch (e) {
      console.warn(`Failed to fetch mediaBlob ${photoRecord.mediaBlobId}:`, e);
    }
  }

  // Case 1: Durable binary Blob exists
  if (blob && typeof blob === 'object' && blob.size > 0) {
    const freshUrl = createTrackedObjectUrl(blob, owner);
    return {
      ...photoRecord,
      blob,
      dataUrl: freshUrl || (isDataUrl(photoRecord.dataUrl) ? photoRecord.dataUrl : null),
      isMissingMedia: false,
      restoredFrom: 'blob',
    };
  }

  // Case 2: Self-contained Data URL exists
  if (isDataUrl(photoRecord.dataUrl)) {
    return {
      ...photoRecord,
      blob: null,
      dataUrl: photoRecord.dataUrl,
      isMissingMedia: false,
      restoredFrom: 'data-url',
    };
  }

  // Case 3: Older project with dead blob: URL and no binary Blob backup
  return {
    ...photoRecord,
    blob: null,
    dataUrl: null,
    isMissingMedia: true,
    missingReason: isBlobUrl(photoRecord.dataUrl)
      ? 'Previous session object URL expired and no binary Blob backup was found.'
      : 'No valid image data stored for this slot.',
  };
}

/**
 * Restores all photos and optional live session video for a saved project.
 */
export async function restoreProjectMedia(project, { fetchMediaBlob = null, owner = 'restored-project' } = {}) {
  if (!project) return null;

  const rawPhotos = Array.isArray(project.photos) ? project.photos : [];
  const restoredPhotos = await Promise.all(
    rawPhotos.map((p) => restorePhotoRecord(p, { fetchMediaBlob, owner }))
  );

  const missingCount = restoredPhotos.filter((p) => p && p.isMissingMedia).length;

  let restoredSessionVideo = null;
  if (project.sessionVideoMeta && typeof fetchMediaBlob === 'function') {
    try {
      const videoBlob = await fetchMediaBlob(project.sessionVideoMeta.mediaBlobId);
      if (videoBlob && videoBlob.size > 0) {
        const videoUrl = createTrackedObjectUrl(videoBlob, `${owner}-video`);
        restoredSessionVideo = {
          blob: videoBlob,
          url: videoUrl,
          ext: project.sessionVideoMeta.ext || 'mp4',
          mimeType: project.sessionVideoMeta.mimeType || videoBlob.type || 'video/mp4',
          width: project.sessionVideoMeta.width || 1280,
          height: project.sessionVideoMeta.height || 720,
          durationSec: project.sessionVideoMeta.durationSec || 0,
          sizeBytes: videoBlob.size,
          captureType: 'live-recording',
          restored: true,
        };
      }
    } catch (e) {
      console.warn('Session video restoration warning:', e);
    }
  }

  return {
    ...project,
    photos: restoredPhotos,
    sessionVideo: restoredSessionVideo,
    hasMissingMedia: missingCount > 0,
    missingMediaCount: missingCount,
  };
}

/**
 * Decodes and caches an image from a photo object, automatically recovering from
 * an expired dataUrl if `photo.blob` is available.
 */
export async function decodePhotoToImage(photoItem) {
  if (!photoItem) return null;

  if (photoItem.img && (photoItem.img.naturalWidth > 0 || photoItem.img.width > 0)) {
    return photoItem.img;
  }

  const loadFromSrc = (src) =>
    new Promise((resolve) => {
      if (!src) return resolve(null);
      if (decodedImageCache.has(src)) {
        return resolve(decodedImageCache.get(src));
      }
      try {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        const timer = setTimeout(() => resolve(null), 6000);
        im.onload = () => {
          clearTimeout(timer);
          if (im.naturalWidth > 0 && im.naturalHeight > 0) {
            if (decodedImageCache.size >= MAX_IMAGE_CACHE_SIZE) {
              const oldestKey = decodedImageCache.keys().next().value;
              if (oldestKey) decodedImageCache.delete(oldestKey);
            }
            decodedImageCache.set(src, im);
            resolve(im);
          } else {
            resolve(null);
          }
        };
        im.onerror = () => {
          clearTimeout(timer);
          resolve(null);
        };
        im.src = src;
      } catch (e) {
        resolve(null);
      }
    });

  // Try existing dataUrl first
  if (photoItem.dataUrl) {
    const img = await loadFromSrc(photoItem.dataUrl);
    if (img) return img;
  }

  // Fallback recovery from Blob if URL was invalidated or missing
  if (photoItem.blob && typeof photoItem.blob === 'object' && photoItem.blob.size > 0) {
    const freshUrl = createTrackedObjectUrl(photoItem.blob, 'decoded-recovery');
    if (freshUrl) {
      photoItem.dataUrl = freshUrl;
      return await loadFromSrc(freshUrl);
    }
  }

  return null;
}

/**
 * Validates an uploaded image file by MIME type, size limit, and actual decode dimensions.
 */
export async function validateUploadedImageFile(file, { maxSizeBytes = 25 * 1024 * 1024, requireTransparencySupport = false } = {}) {
  if (!file) {
    return { valid: false, error: 'No file selected.' };
  }

  const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
  const ext = (file.name || '').split('.').pop()?.toLowerCase() || '';
  const hasAllowedExt = ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext);

  if (!allowedTypes.includes(file.type) && !hasAllowedExt) {
    return { valid: false, error: 'Unsupported file format. Please upload PNG, JPG, WebP, or GIF.' };
  }

  if (requireTransparencySupport && file.type && !['image/png', 'image/webp'].includes(file.type) && !['png', 'webp'].includes(ext)) {
    return { valid: false, error: 'Frame overlay must be a PNG or WebP image supporting transparency.' };
  }

  if (file.size <= 0) {
    return { valid: false, error: 'The selected file is empty (0 bytes).' };
  }

  if (file.size > maxSizeBytes) {
    const limitMb = Math.round(maxSizeBytes / (1024 * 1024));
    return { valid: false, error: `File size exceeds the ${limitMb} MB limit.` };
  }

  const tempUrl = createTrackedObjectUrl(file, 'file-validation');
  try {
    const dims = await new Promise((resolve) => {
      const im = new Image();
      const timer = setTimeout(() => resolve(null), 5000);
      im.onload = () => {
        clearTimeout(timer);
        if (im.naturalWidth > 0 && im.naturalHeight > 0) {
          resolve({ width: im.naturalWidth, height: im.naturalHeight });
        } else {
          resolve(null);
        }
      };
      im.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      im.src = tempUrl;
    });

    if (!dims) {
      revokeTrackedUrl(tempUrl);
      return { valid: false, error: 'File could not be decoded as a valid image. It may be corrupted.' };
    }

    return {
      valid: true,
      width: dims.width,
      height: dims.height,
      mimeType: file.type || (ext === 'png' ? 'image/png' : 'image/jpeg'),
      blob: file,
      objectUrl: tempUrl,
    };
  } catch (err) {
    revokeTrackedUrl(tempUrl);
    return { valid: false, error: err?.message || 'Image validation failed.' };
  }
}

export function clearDecodedImageCache() {
  decodedImageCache.clear();
}
