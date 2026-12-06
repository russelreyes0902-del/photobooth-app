/**
 * Shared Photo Rendering Pipeline for RetroBooth Studio.
 * Guarantees visual parity across Strip Canvas Preview, PNG/JPG/WebP Export,
 * GIF Animation Export, and Slideshow Video Export.
 */

import { buildComposedFilterString, getInterpolatedTintColor } from './filters.js';
import { calculateRotatedDrawPlan } from './geometry.js';

/**
 * Draws a single decoded image into a destination rectangle `(x, y, width, height)`
 * with full support for corner radius clipping, aspect-preserving crop, rotation (0/90/180/270/any),
 * mirroring, zoom, pan, aesthetic filter, intensity, per-slot tone adjustments, soft glow,
 * vignette, and grain.
 */
export function renderPhotoInSlot(
  ctx,
  imgObj,
  {
    x = 0,
    y = 0,
    width,
    height,
    radius = 0,
    transform = {},
    filterId = 'clean-original',
    filterIntensity = 100,
    globalAdjustments = {},
  }
) {
  if (!ctx || !imgObj || width <= 0 || height <= 0) return;

  const srcW = imgObj.naturalWidth || imgObj.width || imgObj.videoWidth || width;
  const srcH = imgObj.naturalHeight || imgObj.height || imgObj.videoHeight || height;
  if (srcW <= 0 || srcH <= 0) return;

  const slotAdj = { ...globalAdjustments, ...(transform?.adjustments || {}) };
  const cssFilter = buildComposedFilterString(filterId, filterIntensity, slotAdj);
  const tintColor = getInterpolatedTintColor(filterId, filterIntensity);

  const plan = calculateRotatedDrawPlan({
    sourceWidth: srcW,
    sourceHeight: srcH,
    targetWidth: width,
    targetHeight: height,
    zoom: transform?.zoom || 1.0,
    panX: transform?.panX || 0,
    panY: transform?.panY || 0,
    rotate: transform?.rotate || 0,
    mirror: Boolean(transform?.mirror),
  });

  ctx.save();
  try {
    // 1. Clip to rounded slot geometry
    ctx.beginPath();
    if (radius > 0 && typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, width, height, radius);
    } else {
      ctx.rect(x, y, width, height);
    }
    ctx.closePath();
    ctx.clip();

    // 2. Apply CSS filter chain
    if (cssFilter && cssFilter !== 'none') {
      ctx.filter = cssFilter;
    }

    // 3. Transform & draw cropped source accurately
    ctx.save();
    ctx.translate(x + width / 2, y + height / 2);
    if (plan.mirror) {
      ctx.scale(-1, 1);
    }
    if (plan.rotateRad !== 0) {
      ctx.rotate(plan.rotateRad);
    }

    ctx.drawImage(
      imgObj,
      plan.sx,
      plan.sy,
      plan.sw,
      plan.sh,
      -plan.drawWidth / 2,
      -plan.drawHeight / 2,
      plan.drawWidth,
      plan.drawHeight
    );
    ctx.restore();

    // Reset filter before overlays
    ctx.filter = 'none';

    // 4. Optional Glam Soft-Glow / Skin-Smoothing composite pass (non-destructive)
    if (slotAdj.softGlow && slotAdj.softGlow > 0) {
      const glowAlpha = Math.min(0.45, (slotAdj.softGlow / 100) * 0.42);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = glowAlpha;
      ctx.filter = `blur(${Math.max(4, Math.round(Math.min(width, height) * 0.015))}px) brightness(1.08)`;
      ctx.translate(x + width / 2, y + height / 2);
      if (plan.mirror) ctx.scale(-1, 1);
      if (plan.rotateRad !== 0) ctx.rotate(plan.rotateRad);
      ctx.drawImage(
        imgObj,
        plan.sx,
        plan.sy,
        plan.sw,
        plan.sh,
        -plan.drawWidth / 2,
        -plan.drawHeight / 2,
        plan.drawWidth,
        plan.drawHeight
      );
      ctx.restore();
    }

    // 5. Interpolated Filter Tint overlay
    if (tintColor) {
      ctx.fillStyle = tintColor;
      ctx.fillRect(x, y, width, height);
    }

    // 6. Vignette falloff
    if (slotAdj.vignette && slotAdj.vignette > 0) {
      const vigFactor = Math.min(1, slotAdj.vignette / 100);
      const cx = x + width / 2;
      const cy = y + height / 2;
      const rad = Math.max(width, height) / 1.4;
      const vigGrad = ctx.createRadialGradient(cx, cy, rad * 0.4, cx, cy, rad);
      vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vigGrad.addColorStop(1, `rgba(0, 0, 0, ${(0.65 * vigFactor).toFixed(2)})`);
      ctx.fillStyle = vigGrad;
      ctx.fillRect(x, y, width, height);
    }

    // 7. Film Grain texture
    if (slotAdj.grain && slotAdj.grain > 0) {
      const grainFactor = Math.min(1, slotAdj.grain / 100);
      ctx.fillStyle = `rgba(0, 0, 0, ${(0.08 * grainFactor).toFixed(3)})`;
      const gStep = Math.max(4, Math.round(width / 160));
      for (let gy = y; gy < y + height; gy += gStep) {
        for (let gx = x; gx < x + width; gx += gStep) {
          if ((gx * 3 + gy * 7) % 5 === 0) {
            ctx.fillRect(gx, gy, 1.5, 1.5);
          }
        }
      }
    }
  } finally {
    ctx.restore();
  }
}
