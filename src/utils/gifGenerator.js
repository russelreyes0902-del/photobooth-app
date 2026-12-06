import * as gifencModule from 'gifenc';
import { decodePhotoToImage } from './mediaManager.js';
import { renderPhotoInSlot } from './photoRenderer.js';

function getGifEnc() {
  const mod = gifencModule;
  const GIFEncoder = mod.GIFEncoder || mod.default?.GIFEncoder || (typeof mod.default === 'function' ? mod.default : null);
  const quantize = mod.quantize || mod.default?.quantize;
  const applyPalette = mod.applyPalette || mod.default?.applyPalette;

  if (!GIFEncoder || !quantize || !applyPalette) {
    throw new Error('GIF encoder functions could not be resolved from gifenc module.');
  }

  return { GIFEncoder, quantize, applyPalette };
}

/**
 * Creates an animated looping GIF from captured/restored photos using the unified
 * photo rendering pipeline (so per-photo rotation, mirror, zoom, pan, filters,
 * adjustments, tint, softGlow, grain, and vignette match Strip & Video exports).
 */
export async function createAnimatedGif({
  photos = [],
  filterId = 'clean-original',
  filterIntensity = 100,
  adjustments = {},
  photoTransforms = {},
  width = 540,
  height = 405,
  frameDelayMs = 500,
  onProgress = () => {},
}) {
  if (!photos || !Array.isArray(photos) || photos.length === 0) {
    throw new Error('No photos available to create GIF.');
  }

  const { GIFEncoder, quantize, applyPalette } = getGifEnc();

  const w = Math.max(100, Math.min(1200, Math.round(width)));
  const h = Math.max(100, Math.min(1200, Math.round(height)));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Unable to create canvas 2D context for GIF.');
  }

  const safeDelay = Math.max(20, frameDelayMs);
  try { onProgress(5); } catch (e) {}

  // Keep slot index associated with each decoded frame so slot transforms/numbering stay exact
  const decodedEntries = await Promise.all(
    photos.map(async (photo, slotIndex) => {
      if (!photo) return null;
      const img = await decodePhotoToImage(photo);
      return img ? { img, slotIndex } : null;
    })
  );

  const validFrames = decodedEntries.filter(Boolean);
  if (validFrames.length === 0) {
    throw new Error('No valid photos could be decoded for GIF generation.');
  }

  try { onProgress(15); } catch (e) {}

  const gif = GIFEncoder();
  const totalSlots = photos.length;

  for (let i = 0; i < validFrames.length; i++) {
    try {
      onProgress(15 + Math.round((i / validFrames.length) * 75));
    } catch (e) {}

    const { img, slotIndex } = validFrames[i];
    const transform = photoTransforms[slotIndex] || {};

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);

    // Unified renderer handles cover crop, rotation, mirror, zoom, pan, filters & tone
    renderPhotoInSlot(ctx, img, {
      x: 0,
      y: 0,
      width: w,
      height: h,
      radius: 0,
      transform,
      filterId,
      filterIntensity,
      globalAdjustments: adjustments,
    });

    // Frame indicator badge preserving original slot identity
    try {
      const scaleFactor = Math.max(0.6, Math.min(1.5, w / 540));
      const badgeW = Math.round(86 * scaleFactor);
      const badgeH = Math.round(26 * scaleFactor);
      const badgeX = w - badgeW - Math.round(14 * scaleFactor);
      const badgeY = h - badgeH - Math.round(12 * scaleFactor);
      const fontSize = Math.round(12 * scaleFactor);

      ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(badgeX, badgeY, badgeW, badgeH, Math.round(6 * scaleFactor));
      } else {
        ctx.rect(badgeX, badgeY, badgeW, badgeH);
      }
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const slotNum = slotIndex + 1;
      const frameLabel = totalSlots <= 9
        ? `0${slotNum} / 0${totalSlots}`
        : `${slotNum} / ${totalSlots}`;
      ctx.fillText(frameLabel, badgeX + badgeW / 2, badgeY + badgeH / 2);
    } catch (badgeErr) {}

    const imageData = ctx.getImageData(0, 0, w, h);
    const { data } = imageData;

    const palette = quantize(data, 256);
    const index = applyPalette(data, palette);

    gif.writeFrame(index, w, h, {
      palette,
      delay: safeDelay,
      repeat: 0,
    });
  }

  try { onProgress(95); } catch (e) {}

  gif.finish();
  const bytes = gif.bytes();
  if (!bytes || bytes.byteLength === 0) {
    throw new Error('GIF encoder produced empty output.');
  }

  const blob = new Blob([bytes], { type: 'image/gif' });
  const url = URL.createObjectURL(blob);

  try { onProgress(100); } catch (e) {}

  return {
    blob,
    url,
    byteSize: bytes.byteLength,
    frameCount: validFrames.length,
    skippedCount: photos.length - validFrames.length,
    width: w,
    height: h,
    delayMs: safeDelay,
  };
}
