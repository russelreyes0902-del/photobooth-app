import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { calculateRotatedDrawPlan } from '../src/utils/geometry.js';
import { calculatePrintSheetPlacements, PRINT_FORMATS } from '../src/utils/printLayout.js';
import { setPngDpiBytes } from '../src/utils/pngDpi.js';

/**
 * Software pixel rasterizer mirroring `renderPhotoInSlot`'s transform & crop pipeline,
 * enabling true pixel-level assertion in Node without a browser GPU.
 */
function rasterizeWithPlan(srcPng, targetW, targetH, { rotate = 0, mirror = false, zoom = 1.0, panX = 0, panY = 0 }) {
  const plan = calculateRotatedDrawPlan({
    sourceWidth: srcPng.width,
    sourceHeight: srcPng.height,
    targetWidth: targetW,
    targetHeight: targetH,
    zoom,
    panX,
    panY,
    rotate,
    mirror,
  });

  // Verify source crop strictly stays inside valid source bounds
  assert.ok(plan.sx >= 0 && plan.sy >= 0, 'Source crop origin must be non-negative');
  assert.ok(plan.sx + plan.sw <= srcPng.width + 0.001, 'Source crop X must stay within sourceWidth');
  assert.ok(plan.sy + plan.sh <= srcPng.height + 0.001, 'Source crop Y must stay within sourceHeight');

  // Verify crop aspect ratio matches destination draw aspect ratio (no stretching!)
  const cropRatio = plan.sw / plan.sh;
  const drawRatio = plan.drawWidth / plan.drawHeight;
  assert.ok(Math.abs(cropRatio - drawRatio) < 0.01, `Aspect ratio mismatch: ${cropRatio} vs ${drawRatio}`);

  const out = new PNG({ width: targetW, height: targetH });
  const cos = Math.cos(-plan.rotateRad);
  const sin = Math.sin(-plan.rotateRad);
  const cx = targetW / 2;
  const cy = targetH / 2;

  for (let y = 0; y < targetH; y++) {
    for (let x = 0; x < targetW; x++) {
      // Inverse transform from output pixel (x, y) back to local rotated rect [-drawWidth/2, drawWidth/2]
      let dx = (x + 0.5) - cx;
      let dy = (y + 0.5) - cy;
      if (plan.mirror) dx = -dx;

      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;

      const u = (lx + plan.drawWidth / 2) / plan.drawWidth;
      const v = (ly + plan.drawHeight / 2) / plan.drawHeight;

      const srcX = Math.min(srcPng.width - 1, Math.max(0, Math.floor(plan.sx + u * plan.sw)));
      const srcY = Math.min(srcPng.height - 1, Math.max(0, Math.floor(plan.sy + v * plan.sh)));

      const sIdx = (srcY * srcPng.width + srcX) * 4;
      const dIdx = (y * targetW + x) * 4;
      out.data[dIdx] = srcPng.data[sIdx];
      out.data[dIdx + 1] = srcPng.data[sIdx + 1];
      out.data[dIdx + 2] = srcPng.data[sIdx + 2];
      out.data[dIdx + 3] = 255;
    }
  }
  return out;
}

function getPixelRgb(png, x, y) {
  const idx = (y * png.width + x) * 4;
  return [png.data[idx], png.data[idx + 1], png.data[idx + 2]];
}

describe('Phase 3 & 4 Pixel-Level Transform & Print Layout Tests', () => {
  function createQuadrantPng(w = 40, h = 40) {
    const png = new PNG({ width: w, height: h });
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const left = x < w / 2;
        const top = y < h / 2;
        // TL=Red, TR=Green, BL=Blue, BR=Yellow
        if (top && left) { png.data[idx] = 255; png.data[idx + 1] = 0; png.data[idx + 2] = 0; }
        else if (top && !left) { png.data[idx] = 0; png.data[idx + 1] = 255; png.data[idx + 2] = 0; }
        else if (!top && left) { png.data[idx] = 0; png.data[idx + 1] = 0; png.data[idx + 2] = 255; }
        else { png.data[idx] = 255; png.data[idx + 1] = 255; png.data[idx + 2] = 0; }
        png.data[idx + 3] = 255;
      }
    }
    return png;
  }

  it('pixel-level: 90° CW rotation maps TL(Red)->TR, TR(Green)->BR, BR(Yellow)->BL, BL(Blue)->TL', () => {
    const src = createQuadrantPng(40, 40);
    const out = rasterizeWithPlan(src, 40, 40, { rotate: 90 });

    assert.deepEqual(getPixelRgb(out, 30, 10), [255, 0, 0]);   // Top-Right is Red
    assert.deepEqual(getPixelRgb(out, 30, 30), [0, 255, 0]);   // Bottom-Right is Green
    assert.deepEqual(getPixelRgb(out, 10, 30), [255, 255, 0]); // Bottom-Left is Yellow
    assert.deepEqual(getPixelRgb(out, 10, 10), [0, 0, 255]);   // Top-Left is Blue
  });

  it('pixel-level: horizontal mirror swaps TL(Red)<->TR(Green) and BL(Blue)<->BR(Yellow)', () => {
    const src = createQuadrantPng(40, 40);
    const out = rasterizeWithPlan(src, 40, 40, { mirror: true });

    assert.deepEqual(getPixelRgb(out, 10, 10), [0, 255, 0]);   // Top-Left is Green
    assert.deepEqual(getPixelRgb(out, 30, 10), [255, 0, 0]);   // Top-Right is Red
    assert.deepEqual(getPixelRgb(out, 10, 30), [255, 255, 0]); // Bottom-Left is Yellow
    assert.deepEqual(getPixelRgb(out, 30, 30), [0, 0, 255]);   // Bottom-Right is Blue
  });

  it('pixel-level: non-square 90° rotation into landscape slot stays inside bounds and preserves aspect ratio', () => {
    const src = createQuadrantPng(80, 40);
    const out = rasterizeWithPlan(src, 60, 40, { rotate: 90 });
    assert.equal(out.width, 60);
    assert.equal(out.height, 40);
  });

  it('Print Studio layouts preserve exact strip aspect ratio across 4x6-duo, 2x6-single, and A4 2x2 grid', () => {
    const stripW = 1200;
    const stripH = 3395;
    const expectedRatio = stripW / stripH;

    // 4x6-duo
    const p4x6 = calculatePrintSheetPlacements('4x6-duo', stripW, stripH);
    assert.equal(p4x6.spec.width, 1200);
    assert.equal(p4x6.spec.height, 1800);
    assert.equal(p4x6.placements.length, 2);
    for (const box of p4x6.placements) {
      const r = box.width / box.height;
      assert.ok(Math.abs(r - expectedRatio) < 0.01, `4x6 strip distorted: ${r} vs ${expectedRatio}`);
    }

    // 2x6-single
    const p2x6 = calculatePrintSheetPlacements('2x6-single', stripW, stripH);
    assert.equal(p2x6.spec.width, 600);
    assert.equal(p2x6.spec.height, 1800);
    assert.equal(p2x6.placements.length, 1);

    // A4 multi (2x2 grid — must NOT stretch into 4x1 vertical columns!)
    const pA4 = calculatePrintSheetPlacements('a4-multi', stripW, stripH);
    assert.equal(pA4.spec.width, 2480);
    assert.equal(pA4.spec.height, 3508);
    assert.equal(pA4.placements.length, 4);
    assert.equal(pA4.placements[0].y, pA4.placements[1].y); // Row 0 aligned
    assert.equal(pA4.placements[2].y, pA4.placements[3].y); // Row 1 aligned
    assert.ok(pA4.placements[2].y > pA4.placements[0].y);   // Row 1 below Row 0
    for (const box of pA4.placements) {
      const r = box.width / box.height;
      assert.ok(Math.abs(r - expectedRatio) < 0.01, `A4 strip distorted: ${r} vs ${expectedRatio}`);
    }
  });

  it('injects a CRC32-valid 300 DPI pHYs chunk into PNG files readable by pngjs', () => {
    const png = new PNG({ width: 10, height: 10 });
    const rawBuf = PNG.sync.write(png);
    const withDpi = setPngDpiBytes(new Uint8Array(rawBuf), 300);

    // Must parse cleanly with CRC verification inside pngjs
    const decoded = PNG.sync.read(Buffer.from(withDpi));
    assert.equal(decoded.width, 10);
    assert.equal(decoded.height, 10);

    // Verify 'pHYs' signature at byte 37..40 and 11811 ppm (0x2e23)
    const view = new DataView(withDpi.buffer, withDpi.byteOffset, withDpi.byteLength);
    assert.equal(String.fromCharCode(withDpi[37], withDpi[38], withDpi[39], withDpi[40]), 'pHYs');
    assert.equal(view.getUint32(41, false), 11811);
    assert.equal(view.getUint32(45, false), 11811);
    assert.equal(withDpi[49], 1);
  });
});
