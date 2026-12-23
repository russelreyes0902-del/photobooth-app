/**
 * Unified geometry, crop, rotation, and layout calculation utilities for RetroBooth Studio.
 * Ensures mathematically exact, distortion-free rendering across viewfinder, canvas preview,
 * GIF export, video export, and print layouts.
 */

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/**
 * Computes exact unrotated source crop `(sx, sy, sw, sh)` in source pixel coordinates
 * plus destination draw rectangle `(drawWidth, drawHeight)` in rotated local context space.
 *
 * Prevents out-of-bounds source reads and aspect distortion for ANY rotation (0, 90, 180, 270, arbitrary)
 * and mirroring state.
 */
export function calculateRotatedDrawPlan({
  sourceWidth,
  sourceHeight,
  targetWidth,
  targetHeight,
  zoom = 1.0,
  panX = 0,
  panY = 0,
  rotate = 0,
  mirror = false,
}) {
  const sw = Math.max(1, sourceWidth || 1);
  const sh = Math.max(1, sourceHeight || 1);
  const tw = Math.max(1, targetWidth || 1);
  const th = Math.max(1, targetHeight || 1);

  const normalizedRotate = ((rotate || 0) % 360 + 360) % 360;
  const rad = (normalizedRotate * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));

  // Size of axis-aligned unrotated rect needed in rotated space to completely cover tw x th
  const localDestW = Math.max(1, tw * absCos + th * absSin);
  const localDestH = Math.max(1, tw * absSin + th * absCos);

  const localTargetRatio = localDestW / localDestH;
  const sourceRatio = sw / sh;

  let baseCropW, baseCropH;
  if (sourceRatio > localTargetRatio) {
    baseCropH = sh;
    baseCropW = sh * localTargetRatio;
  } else {
    baseCropW = sw;
    baseCropH = sw / localTargetRatio;
  }

  const safeZoom = Math.max(1.0, zoom || 1.0);
  const cropW = clamp(baseCropW / safeZoom, 1, sw);
  const cropH = clamp(baseCropH / safeZoom, 1, sh);

  // Transform screen-space pan (panX, panY) into unrotated source coordinates
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const screenX = (panX || 0) * (mirror ? -1 : 1);
  const screenY = panY || 0;

  const localPanX = clamp(screenX * cos + screenY * sin, -1, 1);
  const localPanY = clamp(-screenX * sin + screenY * cos, -1, 1);

  const maxPanX = Math.max(0, (sw - cropW) / 2);
  const maxPanY = Math.max(0, (sh - cropH) / 2);

  const sx = clamp((sw - cropW) / 2 + localPanX * maxPanX, 0, Math.max(0, sw - cropW));
  const sy = clamp((sh - cropH) / 2 + localPanY * maxPanY, 0, Math.max(0, sh - cropH));

  return {
    sx,
    sy,
    sw: cropW,
    sh: cropH,
    drawWidth: localDestW,
    drawHeight: localDestH,
    rotateDeg: normalizedRotate,
    rotateRad: rad,
    mirror: Boolean(mirror),
  };
}

/**
 * Calculates source cropping rectangle to achieve 'cover' object-fit inside a target rectangle.
 * Preserves backward-compatible return properties while guaranteeing bounds strictly inside
 * source dimensions.
 */
export function calculateCoverCrop({
  sourceWidth,
  sourceHeight,
  targetWidth,
  targetHeight,
  zoom = 1.0,
  panX = 0,
  panY = 0,
  rotate = 0,
  mirror = false,
}) {
  const sw = Math.max(1, sourceWidth || 1);
  const sh = Math.max(1, sourceHeight || 1);
  const is90or270 = Math.abs((rotate || 0) % 180) === 90;
  const effectiveSW = is90or270 ? sh : sw;
  const effectiveSH = is90or270 ? sw : sh;

  const plan = calculateRotatedDrawPlan({
    sourceWidth: sw,
    sourceHeight: sh,
    targetWidth,
    targetHeight,
    zoom,
    panX,
    panY,
    rotate,
    mirror,
  });

  return {
    sx: plan.sx,
    sy: plan.sy,
    sw: plan.sw,
    sh: plan.sh,
    drawWidth: plan.drawWidth,
    drawHeight: plan.drawHeight,
    effectiveSW,
    effectiveSH,
    rotate: plan.rotateDeg,
  };
}

/**
 * Resolves the active viewfinder display aspect ratio (`width / height`).
 * Ensures a landscape device viewport never falls back to a portrait capture ratio.
 */
export function resolveViewfinderAspectRatio({
  clientWidth = 0,
  clientHeight = 0,
  viewportWidth = 0,
  viewportHeight = 0,
} = {}) {
  const isLandscapeViewport = viewportWidth > 0 && viewportHeight > 0 && viewportWidth > viewportHeight;

  if (clientWidth > 0 && clientHeight > 0) {
    const raw = clientWidth / clientHeight;
    if (isLandscapeViewport && raw < 1.0) {
      return 4 / 3;
    }
    return raw;
  }

  if (viewportWidth > 0 && viewportHeight > 0) {
    return isLandscapeViewport ? 4 / 3 : 3 / 4;
  }

  return null;
}

/**
 * Resolves the rotation angle (0, 90, 180, 270) needed to turn a raw camera
 * `<video>` frame upright before cropping and mirroring.
 *
 * Addresses the iPadOS Safari WebKit quirk where `ctx.drawImage(video)` draws
 * a portrait sensor buffer rotated 90° sideways (top of head pointing left in
 * raw unmirrored coordinates) while the device is in landscape mode.
 */
export function resolveCaptureRotationDeg({
  rawWidth = 0,
  rawHeight = 0,
  isLandscapeViewport = false,
  isIOSOrIPadOS = false,
  manualRotation = 'auto',
} = {}) {
  if (manualRotation !== 'auto' && manualRotation !== null && manualRotation !== undefined) {
    const parsed = Number(manualRotation);
    if ([0, 90, 180, 270].includes(parsed)) return parsed;
  }

  // On iPadOS Safari in landscape, portrait raw video frames need +90° CW to sit upright
  if (isIOSOrIPadOS && isLandscapeViewport && rawWidth > 0 && rawHeight > 0 && rawWidth < rawHeight) {
    return 90;
  }

  return 0;
}

/**
 * Calculates the viewfinder crop rectangle matching what the camera shows on screen.
 * First matches `targetAspectRatio` (the CSS `object-cover` box shown in `<video>`),
 * then applies `lensZoomScale` (e.g., 1.38x in 1x mode, 1.0x in Wide/0.5x mode).
 * Returns even `outputWidth` and `outputHeight` in the matched orientation.
 */
export function calculateViewfinderCrop(videoW, videoH, lensZoomScale = 1.0, targetAspectRatio = null) {
  const vw = Math.max(1, videoW || 1280);
  const vh = Math.max(1, videoH || 720);
  const scale = Math.max(1.0, lensZoomScale || 1.0);

  let coverW = vw;
  let coverH = vh;

  if (targetAspectRatio && Number.isFinite(targetAspectRatio) && targetAspectRatio > 0) {
    const sourceRatio = vw / vh;
    if (sourceRatio > targetAspectRatio) {
      coverH = vh;
      coverW = vh * targetAspectRatio;
    } else {
      coverW = vw;
      coverH = vw / targetAspectRatio;
    }
  }

  const sw = coverW / scale;
  const sh = coverH / scale;
  const sx = Math.max(0, (vw - sw) / 2);
  const sy = Math.max(0, (vh - sh) / 2);

  const outputWidth = Math.max(2, Math.round(coverW / 2) * 2);
  const outputHeight = Math.max(2, Math.round(coverH / 2) * 2);

  return {
    sx,
    sy,
    sw,
    sh,
    coverW,
    coverH,
    outputWidth,
    outputHeight,
    vw,
    vh,
    scale,
  };
}

/**
 * Dynamically generates cutout slots for any number of cuts (1, 2, 3, 4, 6, 8)
 * for customizable layouts (vertical strip, 2x2 grid, 2x3 grid, postcard).
 */
export function generateCutoutSlots({
  count = 4,
  baseWidth = 1200,
  baseHeight = 3600,
  layout = 'strip', // 'strip' | 'grid' | 'postcard'
  paddingX = 80,
  paddingY = 120,
  footerHeight = 240,
  gap = 60,
  radius = 16,
}) {
  const slots = [];
  const availableW = baseWidth - paddingX * 2;
  const availableH = baseHeight - paddingY - footerHeight;

  if (layout === 'grid' || (count === 4 && layout === 'square')) {
    const cols = 2;
    const rows = Math.ceil(count / cols);
    const slotW = (availableW - gap * (cols - 1)) / cols;
    const slotH = (availableH - gap * (rows - 1)) / rows;

    for (let i = 0; i < count; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      slots.push({
        index: i,
        x: Math.round(paddingX + col * (slotW + gap)),
        y: Math.round(paddingY + row * (slotH + gap)),
        width: Math.round(slotW),
        height: Math.round(slotH),
        radius,
      });
    }
  } else {
    const slotW = availableW;
    const slotH = (availableH - gap * (count - 1)) / count;

    for (let i = 0; i < count; i++) {
      slots.push({
        index: i,
        x: Math.round(paddingX),
        y: Math.round(paddingY + i * (slotH + gap)),
        width: Math.round(slotW),
        height: Math.round(slotH),
        radius,
      });
    }
  }

  return slots;
}
