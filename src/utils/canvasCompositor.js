import { decodePhotoToImage, isDataUrl } from './mediaManager.js';
import { renderPhotoInSlot } from './photoRenderer.js';
import { getStickerById, loadStickerImage } from './stickers.js';

// Cache for template & branding overlays
const overlayCache = new Map();
const MAX_OVERLAY_CACHE = 24;

/**
 * Loads and caches a template or branding overlay image with safety timeout
 */
export function loadTemplateImage(src) {
  if (!src) return Promise.resolve(null);
  if (overlayCache.has(src)) {
    return Promise.resolve(overlayCache.get(src));
  }
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';

      const timer = setTimeout(() => {
        resolve(null);
      }, 4000);

      img.onload = () => {
        clearTimeout(timer);
        try {
          if (overlayCache.size >= MAX_OVERLAY_CACHE) {
            const oldestKey = overlayCache.keys().next().value;
            if (oldestKey) overlayCache.delete(oldestKey);
          }
          overlayCache.set(src, img);
        } catch (e) {}
        resolve(img);
      };

      img.onerror = (err) => {
        clearTimeout(timer);
        console.warn(`Safe template load warning for ${src}:`, err);
        resolve(null);
      };

      img.src = src;
    } catch (err) {
      console.warn('loadTemplateImage uncaught error:', err);
      resolve(null);
    }
  });
}

/**
 * Draws background pattern on canvas
 */
function drawBackgroundPattern(ctx, pattern, width, height) {
  if (!pattern || pattern === 'none') return;
  ctx.save();
  try {
    if (pattern === 'dots') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.04)';
      const step = 28;
      for (let y = step / 2; y < height; y += step) {
        for (let x = step / 2; x < width; x += step) {
          ctx.beginPath();
          ctx.arc(x, y, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (pattern === 'grid') {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.035)';
      ctx.lineWidth = 1.5;
      const step = 36;
      ctx.beginPath();
      for (let x = 0; x < width; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      for (let y = 0; y < height; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();
    } else if (pattern === 'stripes') {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.03)';
      ctx.lineWidth = 4;
      const step = 24;
      ctx.beginPath();
      for (let x = -height; x < width + height; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x + height, height);
      }
      ctx.stroke();
    } else if (pattern === 'grain') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.025)';
      for (let y = 0; y < height; y += 10) {
        for (let x = 0; x < width; x += 10) {
          if ((x * 7 + y * 13) % 4 === 0) {
            ctx.fillRect(x, y, 2, 2);
          }
        }
      }
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Composites the photobooth strip onto an HTML5 canvas via offscreen buffer swap
 * with per-canvas sequence IDs so superseded async renders never partially paint
 * onto the visible canvas.
 */
export async function renderPhotoStrip({
  canvas,
  template,
  photos = [],
  filterId = 'clean-original',
  filterIntensity = 100,
  adjustments = {},
  photoTransforms = {},
  paperColor = '#ffffff',
  paperPattern = 'none',
  borders = { width: 0, color: '#ffffff', radius: 14 },
  stickers = [],
  texts = [],
  eventMeta = null,
  dateStamp = true,
  customFooterText = '',
  isPreview = false,
  cancelToken = null,
}) {
  if (!canvas || !template) return null;

  canvas._renderSeqId = (canvas._renderSeqId || 0) + 1;
  const currentSeq = canvas._renderSeqId;
  const isAborted = () => Boolean(cancelToken?.isCancelled || canvas._renderSeqId !== currentSeq);

  try {
    let exportW = template.exportWidth || 1200;
    let exportH = template.exportHeight || 3600;

    if (isPreview) {
      exportW = Math.round(exportW * 0.5);
      exportH = Math.round(exportH * 0.5);
    }

    // Render onto offscreen canvas first so visible canvas never flickers or corrupts on cancellation
    const offscreen = typeof document !== 'undefined' ? document.createElement('canvas') : canvas;
    offscreen.width = exportW;
    offscreen.height = exportH;

    const ctx = offscreen.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Failed to acquire canvas 2D rendering context');

    // STEP 1: BACKGROUND COLOR & PATTERN
    ctx.fillStyle = paperColor || template.defaultPaper || '#ffffff';
    ctx.fillRect(0, 0, exportW, exportH);
    drawBackgroundPattern(ctx, paperPattern, exportW, exportH);

    // STEP 2: PRE-DECODE PHOTOS & DRAW CUTOUT SLOTS
    const scaleX = exportW / (template.baseWidth || 1200);
    const scaleY = exportH / (template.baseHeight || 3600);
    const cutouts = Array.isArray(template.cutouts) && template.cutouts.length > 0 ? template.cutouts : [];
    const slotCount = template.slotCount || cutouts.length || 4;

    const decodedSlots = await Promise.all(
      Array.from({ length: slotCount }).map((_, i) => decodePhotoToImage(photos[i]))
    );
    if (isAborted()) return null;

    for (let i = 0; i < slotCount; i++) {
      const rawCutout = cutouts[i] || {
        x: 80,
        y: 120 + i * 700,
        width: 1040,
        height: 640,
        radius: 14,
      };

      const cutout = {
        x: rawCutout.x * scaleX,
        y: rawCutout.y * scaleY,
        width: rawCutout.width * scaleX,
        height: rawCutout.height * scaleY,
        radius: (borders?.radius ?? (rawCutout.radius || 12)) * scaleX,
      };

      const imgObj = decodedSlots[i];
      if (imgObj) {
        const transform = photoTransforms[i] || {};
        renderPhotoInSlot(ctx, imgObj, {
          x: cutout.x,
          y: cutout.y,
          width: cutout.width,
          height: cutout.height,
          radius: cutout.radius,
          transform,
          filterId,
          filterIntensity,
          globalAdjustments: adjustments,
        });

        // Photo slot border
        if (borders?.width && borders.width > 0) {
          ctx.save();
          try {
            ctx.strokeStyle = borders.color || '#ffffff';
            ctx.lineWidth = borders.width * scaleX;
            ctx.beginPath();
            if (cutout.radius > 0 && typeof ctx.roundRect === 'function') {
              ctx.roundRect(cutout.x, cutout.y, cutout.width, cutout.height, cutout.radius);
            } else {
              ctx.rect(cutout.x, cutout.y, cutout.width, cutout.height);
            }
            ctx.stroke();
          } finally {
            ctx.restore();
          }
        }
      } else {
        // Empty placeholder slot (or missing media indicator)
        const isMissing = Boolean(photos[i]?.isMissingMedia);
        ctx.save();
        try {
          ctx.fillStyle = isMissing ? 'rgba(244, 63, 94, 0.14)' : 'rgba(235, 230, 222, 0.45)';
          ctx.beginPath();
          if (cutout.radius > 0 && typeof ctx.roundRect === 'function') {
            ctx.roundRect(cutout.x, cutout.y, cutout.width, cutout.height, cutout.radius);
          } else {
            ctx.rect(cutout.x, cutout.y, cutout.width, cutout.height);
          }
          ctx.fill();

          ctx.fillStyle = isMissing ? 'rgba(244, 63, 94, 0.85)' : 'rgba(120, 110, 100, 0.4)';
          ctx.font = `600 ${Math.round(32 * scaleX)}px 'Plus Jakarta Sans', sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(
            isMissing ? `Missing Photo 0${i + 1}` : `Shot 0${i + 1}`,
            cutout.x + cutout.width / 2,
            cutout.y + cutout.height / 2
          );
        } finally {
          ctx.restore();
        }
      }
    }

    // STEP 3: TEMPLATE OVERLAY (Frame PNG)
    if (template.src || template.fallbackSrc) {
      let overlayImg = await loadTemplateImage(template.src);
      if (isAborted()) return null;
      if (!overlayImg && template.fallbackSrc) {
        overlayImg = await loadTemplateImage(template.fallbackSrc);
        if (isAborted()) return null;
      }
      if (overlayImg) {
        ctx.save();
        try {
          ctx.filter = 'none';
          ctx.drawImage(overlayImg, 0, 0, exportW, exportH);
        } finally {
          ctx.restore();
        }
      }
    }

    // STEP 3B: OPTIONAL EVENT BRANDING LOGO OVERLAY (PNG)
    if (eventMeta?.logoDataUrl && isDataUrl(eventMeta.logoDataUrl)) {
      const logoImg = await loadTemplateImage(eventMeta.logoDataUrl);
      if (isAborted()) return null;
      if (logoImg) {
        ctx.save();
        try {
          const maxLogoW = exportW * 0.28;
          const maxLogoH = 95 * scaleY;
          const ratio = (logoImg.naturalWidth || 1) / (logoImg.naturalHeight || 1);
          let lw = maxLogoW;
          let lh = lw / ratio;
          if (lh > maxLogoH) {
            lh = maxLogoH;
            lw = lh * ratio;
          }
          ctx.globalAlpha = 0.92;
          ctx.drawImage(logoImg, (exportW - lw) / 2, exportH - lh - Math.round(92 * scaleY), lw, lh);
        } finally {
          ctx.restore();
        }
      }
    }

    // STEP 4: STICKERS & DECORATIONS LAYER
    if (Array.isArray(stickers) && stickers.length > 0) {
      const sortedStickers = [...stickers].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));

      for (const st of sortedStickers) {
        if (!st || !st.type) continue;
        const stickerDef = getStickerById(st.type);
        if (!stickerDef) continue;

        const stickerImg = await loadStickerImage(stickerDef);
        if (isAborted()) return null;
        if (stickerImg) {
          ctx.save();
          try {
            const posX = (st.x ?? 0.5) * exportW;
            const posY = (st.y ?? 0.5) * exportH;
            const size = (st.size ?? 120) * scaleX;
            const rot = ((st.rotation ?? 0) * Math.PI) / 180;
            ctx.globalAlpha = st.opacity ?? 1.0;
            ctx.translate(posX, posY);
            if (rot !== 0) ctx.rotate(rot);
            ctx.drawImage(stickerImg, -size / 2, -size / 2, size, size);
          } finally {
            ctx.restore();
          }
        }
      }
    }

    // STEP 5: CUSTOM TEXT ELEMENTS
    if (Array.isArray(texts) && texts.length > 0) {
      for (const txt of texts) {
        if (!txt || !txt.text) continue;
        ctx.save();
        try {
          const posX = (txt.x ?? 0.5) * exportW;
          const posY = (txt.y ?? 0.9) * exportH;
          const fontSz = Math.round((txt.fontSize ?? 32) * scaleX);
          const fontFam = txt.fontFamily || 'Plus Jakarta Sans';
          const weight = txt.fontWeight || '700';
          const rot = ((txt.rotation ?? 0) * Math.PI) / 180;

          ctx.translate(posX, posY);
          if (rot !== 0) ctx.rotate(rot);

          ctx.font = `${weight} ${fontSz}px '${fontFam}', sans-serif`;
          ctx.textAlign = txt.align || 'center';
          ctx.textBaseline = 'middle';

          if (txt.shadowColor) {
            ctx.shadowColor = txt.shadowColor;
            ctx.shadowBlur = 8 * scaleX;
            ctx.shadowOffsetX = 2 * scaleX;
            ctx.shadowOffsetY = 2 * scaleX;
          }

          if (txt.outlineColor && txt.outlineWidth) {
            ctx.strokeStyle = txt.outlineColor;
            ctx.lineWidth = txt.outlineWidth * scaleX;
            ctx.strokeText(txt.text, 0, 0);
          }

          ctx.fillStyle = txt.color || '#1e293b';
          ctx.fillText(txt.text, 0, 0);
        } finally {
          ctx.restore();
        }
      }
    }

    // STEP 6: FOOTER TIMESTAMP & EVENT BRANDING
    if (dateStamp || customFooterText || eventMeta?.eventName || eventMeta?.clientNames || eventMeta?.hashtag) {
      ctx.save();
      try {
        const now = new Date();
        const formattedDate =
          eventMeta?.eventDate ||
          `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;

        const eventLabel = [eventMeta?.clientNames || eventMeta?.eventName, formattedDate, eventMeta?.hashtag]
          .filter(Boolean)
          .join('  •  ');
        const text = customFooterText || eventMeta?.footerText || (eventLabel || `${formattedDate}  •  RETROBOOTH STUDIO`);

        const isDarkBg = paperColor === '#101216' || template.id === 'classic-film';
        ctx.fillStyle = isDarkBg ? 'rgba(226, 200, 150, 0.9)' : 'rgba(50, 50, 60, 0.8)';
        ctx.font = `700 ${Math.round(24 * scaleX)}px 'Space Grotesk', 'Plus Jakarta Sans', sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(text, exportW / 2, exportH - Math.round(52 * scaleY));
      } finally {
        ctx.restore();
      }
    }

    if (isAborted()) return null;

    // Atomic copy from offscreen buffer onto target visible canvas
    if (offscreen !== canvas) {
      if (canvas.width !== exportW || canvas.height !== exportH) {
        canvas.width = exportW;
        canvas.height = exportH;
      }
      const targetCtx = canvas.getContext('2d', { willReadFrequently: true });
      if (targetCtx) {
        targetCtx.clearRect(0, 0, exportW, exportH);
        targetCtx.drawImage(offscreen, 0, 0);
      }
    }

    return canvas;
  } catch (err) {
    console.error('Fatal renderPhotoStrip error:', err);
    throw err;
  }
}
