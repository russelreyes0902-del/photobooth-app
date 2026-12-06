/**
 * Aspect-Ratio Preserving 300 DPI Print Sheet Geometry Engine.
 * Guarantees consistent dimensions across metadata, preview container, canvas output,
 * and physical CSS @page rules without stretching photo strips.
 */

export const PRINT_FORMATS = {
  '4x6-duo': {
    id: '4x6-duo',
    name: '4" × 6" Postcard (Two 2×6" Strips)',
    desc: 'Standard photobooth dual print for guest & host album',
    width: 1200,
    height: 1800,
    physicalWidthIn: 4,
    physicalHeightIn: 6,
    pageCssSize: '4in 6in',
    orientation: 'portrait',
    cols: 2,
    rows: 1,
    strips: 2,
    dpi: 300,
  },
  '2x6-single': {
    id: '2x6-single',
    name: '2" × 6" Single Photo Strip',
    desc: 'Single pocket photo strip print',
    width: 600,
    height: 1800,
    physicalWidthIn: 2,
    physicalHeightIn: 6,
    pageCssSize: '2in 6in',
    orientation: 'portrait',
    cols: 1,
    rows: 1,
    strips: 1,
    dpi: 300,
  },
  'a4-multi': {
    id: 'a4-multi',
    name: 'A4 Multi-Sheet (2×2 Grid • 4 Strips)',
    desc: 'Fits 4 full-aspect strips in a balanced 2×2 grid on A4 paper',
    width: 2480,
    height: 3508,
    physicalWidthIn: 8.27,
    physicalHeightIn: 11.69,
    pageCssSize: 'A4 portrait',
    orientation: 'portrait',
    cols: 2,
    rows: 2,
    strips: 4,
    dpi: 300,
  },
};

/**
 * Fits a rectangle of aspect `srcWidth / srcHeight` uniformly ("contain") centered inside a cell box.
 */
export function fitRectContain(srcWidth, srcHeight, boxX, boxY, boxW, boxH) {
  const sw = Math.max(1, srcWidth || 1200);
  const sh = Math.max(1, srcHeight || 3600);
  const scale = Math.min(boxW / sw, boxH / sh);
  const drawW = Math.round(sw * scale);
  const drawH = Math.round(sh * scale);
  const drawX = Math.round(boxX + (boxW - drawW) / 2);
  const drawY = Math.round(boxY + (boxH - drawH) / 2);

  return { x: drawX, y: drawY, width: drawW, height: drawH };
}

/**
 * Computes exact placements and cut lines for a chosen print format and strip aspect ratio.
 */
export function calculatePrintSheetPlacements(formatId = '4x6-duo', sourceWidth = 1200, sourceHeight = 3600) {
  const spec = PRINT_FORMATS[formatId] || PRINT_FORMATS['4x6-duo'];
  const { width, height, cols, rows } = spec;

  const outerMarginX = Math.round(width * 0.025);
  const outerMarginY = Math.round(height * 0.02);
  const gutterX = cols > 1 ? Math.round(width * 0.025) : 0;
  const gutterY = rows > 1 ? Math.round(height * 0.025) : 0;

  const cellW = (width - outerMarginX * 2 - gutterX * (cols - 1)) / cols;
  const cellH = (height - outerMarginY * 2 - gutterY * (rows - 1)) / rows;

  const placements = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cellX = outerMarginX + c * (cellW + gutterX);
      const cellY = outerMarginY + r * (cellH + gutterY);
      const fitted = fitRectContain(sourceWidth, sourceHeight, cellX, cellY, cellW, cellH);
      placements.push({
        index: r * cols + c,
        row: r,
        col: c,
        ...fitted,
      });
    }
  }

  // Cut lines between columns and rows
  const cutLines = [];
  if (cols > 1) {
    for (let c = 0; c < cols - 1; c++) {
      const cutX = Math.round(outerMarginX + (c + 1) * cellW + c * gutterX + gutterX / 2);
      cutLines.push({
        orientation: 'vertical',
        x1: cutX,
        y1: Math.round(outerMarginY * 0.5),
        x2: cutX,
        y2: Math.round(height - outerMarginY * 0.5),
      });
    }
  }
  if (rows > 1) {
    for (let r = 0; r < rows - 1; r++) {
      const cutY = Math.round(outerMarginY + (r + 1) * cellH + r * gutterY + gutterY / 2);
      cutLines.push({
        orientation: 'horizontal',
        x1: Math.round(outerMarginX * 0.5),
        y1: cutY,
        x2: Math.round(width - outerMarginX * 0.5),
        y2: cutY,
      });
    }
  }

  return {
    spec,
    placements,
    cutLines,
  };
}
