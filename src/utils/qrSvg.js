/**
 * Pure Offline Byte-Mode QR Code Matrix & SVG Generator (Versions 1–6, ECC Level L).
 * Enables zero-network scannable QR codes when paired with a configured LAN Companion
 * or Cloud Delivery endpoint URL.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function polyMul(p, q) {
  const res = new Uint8Array(p.length + q.length - 1);
  for (let j = 0; j < q.length; j++) {
    for (let i = 0; i < p.length; i++) {
      res[i + j] ^= gfMul(p[i], q[j]);
    }
  }
  return res;
}

function rsGeneratorPoly(ecCount) {
  let g = new Uint8Array([1]);
  for (let i = 0; i < ecCount; i++) {
    g = polyMul(g, new Uint8Array([1, GF_EXP[i]]));
  }
  return g;
}

function rsComputeEcc(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const factor = res[i];
    if (factor !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], factor);
      }
    }
  }
  return res.slice(data.length);
}

// Version 1..6 ECC-L single-block specs (byte capacities accommodate up to ~134 ASCII bytes cleanly)
const VERSION_SPECS = [
  { version: 1, size: 21, dataBytes: 19, ecBytes: 7, blocks: 1, align: [] },
  { version: 2, size: 25, dataBytes: 34, ecBytes: 10, blocks: 1, align: [18] },
  { version: 3, size: 29, dataBytes: 55, ecBytes: 15, blocks: 1, align: [22] },
  { version: 4, size: 33, dataBytes: 80, ecBytes: 20, blocks: 1, align: [26] },
  { version: 5, size: 37, dataBytes: 108, ecBytes: 26, blocks: 1, align: [30] },
  { version: 6, size: 41, dataBytes: 136, ecBytes: 18, blocks: 2, align: [34] },
];

// Format info strings for ECC Level L (bits 01) + masks 0..7 (precomputed BCH + XOR 0x5412)
const FORMAT_L_MASKS = [
  0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976,
];

function encodeByteCodewords(bytes, totalDataBytes) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  // Mode 0100 (Byte), 8-bit character count indicator (valid for versions 1..9)
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = totalDataBytes * 8;
  const terminator = Math.min(4, maxBits - bits.length);
  pushBits(0, terminator);
  while (bits.length % 8 !== 0) bits.push(0);

  const out = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
    out.push(val);
  }
  const padBytes = [0xec, 0x11];
  let pi = 0;
  while (out.length < totalDataBytes) {
    out.push(padBytes[pi % 2]);
    pi++;
  }
  return new Uint8Array(out);
}

export function generateQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  const spec = VERSION_SPECS.find((s) => bytes.length <= s.dataBytes - 2);
  if (!spec) {
    throw new Error('URL/payload exceeds offline QR capacity (max ~134 chars). Use a shorter delivery token URL.');
  }

  const data = encodeByteCodewords(bytes, spec.dataBytes);
  let codewords = [];

  if (spec.blocks === 1) {
    const ecc = rsComputeEcc(data, spec.ecBytes);
    codewords = [...data, ...ecc];
  } else {
    const bSize = Math.floor(data.length / spec.blocks);
    const dBlocks = [];
    const eBlocks = [];
    for (let b = 0; b < spec.blocks; b++) {
      const slice = data.slice(b * bSize, (b + 1) * bSize);
      dBlocks.push(slice);
      eBlocks.push(rsComputeEcc(slice, spec.ecBytes));
    }
    for (let i = 0; i < bSize; i++) {
      for (let b = 0; b < spec.blocks; b++) codewords.push(dBlocks[b][i]);
    }
    for (let i = 0; i < spec.ecBytes; i++) {
      for (let b = 0; b < spec.blocks; b++) codewords.push(eBlocks[b][i]);
    }
  }

  const N = spec.size;
  const matrix = Array.from({ length: N }, () => new Array(N).fill(null));
  const reserved = Array.from({ length: N }, () => new Array(N).fill(false));

  const setFixed = (r, c, dark) => {
    if (r >= 0 && r < N && c >= 0 && c < N) {
      matrix[r][c] = dark ? 1 : 0;
      reserved[r][c] = true;
    }
  };

  const placeFinder = (top, left) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= N || c < 0 || c >= N) continue;
        const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inBox &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFixed(r, c, dark);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, N - 7);
  placeFinder(N - 7, 0);

  for (const pos of spec.align) {
    const placeAlign = (ar, ac) => {
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFixed(ar + dr, ac + dc, dark);
        }
      }
    };
    placeAlign(pos, pos);
    if (spec.version >= 2 && pos > 10) {
      // Single non-overlapping alignment pattern for v2..v6 sits strictly at (pos, pos)
    }
  }

  for (let i = 8; i < N - 8; i++) {
    setFixed(6, i, i % 2 === 0);
    setFixed(i, 6, i % 2 === 0);
  }
  setFixed(N - 8, 8, true); // Dark module

  // Reserve format info cells
  for (let i = 0; i < 9; i++) {
    if (!reserved[8][i]) reserved[8][i] = true;
    if (!reserved[i][8]) reserved[i][8] = true;
  }
  for (let i = N - 8; i < N; i++) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }

  // Place data bits in upward/downward zig-zag columns with Mask 0: (r + c) % 2 === 0
  const maskIndex = 0;
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let col = N - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < N; step++) {
      const r = upward ? N - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx;
        if (reserved[r][c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >> 3] >>> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        const masked = ((r + c) % 2 === 0) ? (bit ^ 1) : bit;
        matrix[r][c] = masked;
      }
    }
    upward = !upward;
  }

  // Write 15-bit Format Information for ECC-L + Mask 0
  const fmt = FORMAT_L_MASKS[maskIndex];
  for (let i = 0; i < 15; i++) {
    const bit = (fmt >>> i) & 1;
    // Vertical along col 8
    if (i < 6) setFixed(i, 8, bit === 1);
    else if (i < 8) setFixed(i + 1, 8, bit === 1);
    else setFixed(N - 15 + i, 8, bit === 1);

    // Horizontal along row 8
    if (i < 8) setFixed(8, N - 1 - i, bit === 1);
    else if (i < 9) setFixed(8, 15 - i, bit === 1);
    else setFixed(8, 15 - i - 1, bit === 1);
  }

  return matrix;
}

/**
 * Renders a QR matrix cleanly as a crisp SVG string with quiet zone.
 */
export function renderQrSvg(text, sizePx = 220) {
  const matrix = generateQrMatrix(text);
  const N = matrix.length;
  const quiet = 2;
  const viewSize = N + quiet * 2;
  let path = '';
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      if (matrix[r][c] === 1) {
        path += `M${c + quiet},${r + quiet}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges"><rect width="${viewSize}" height="${viewSize}" fill="#ffffff"/><path d="${path}" fill="#000000"/></svg>`;
}
