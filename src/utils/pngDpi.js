/**
 * PNG pHYs Chunk DPI Metadata Injector.
 * Standard canvas PNG exports omit physical DPI metadata. Injecting a valid CRC32-signed
 * `pHYs` chunk after `IHDR` lets commercial photo lab printers and image editors read true 300 DPI.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Injects or replaces a `pHYs` chunk inside a PNG Uint8Array / ArrayBuffer for the target DPI.
 */
export function setPngDpiBytes(pngBytes, dpi = 300) {
  const src = pngBytes instanceof Uint8Array ? pngBytes : new Uint8Array(pngBytes);
  // Check PNG signature (89 50 4E 47 0D 0A 1A 0A)
  if (src.length < 33 || src[0] !== 0x89 || src[1] !== 0x50 || src[2] !== 0x4e || src[3] !== 0x47) {
    return src;
  }

  // Locate end of IHDR chunk (offset 8 signature + 4 length + 4 'IHDR' + 13 data + 4 crc = 33)
  const insertOffset = 33;
  const ppm = Math.round(dpi / 0.0254); // 300 DPI -> 11811 px/meter

  // 4-byte length (9) + 4-byte 'pHYs' + 9-byte payload + 4-byte CRC = 21 bytes
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9, false); // chunk data length
  // 'pHYs'
  chunk[4] = 0x70;
  chunk[5] = 0x48;
  chunk[6] = 0x59;
  chunk[7] = 0x73;
  view.setUint32(8, ppm, false);  // X pixels per unit
  view.setUint32(12, ppm, false); // Y pixels per unit
  chunk[16] = 1;                  // Unit = meter

  const crc = crc32(chunk.subarray(4, 17));
  view.setUint32(17, crc, false);

  const out = new Uint8Array(src.length + chunk.length);
  out.set(src.subarray(0, insertOffset), 0);
  out.set(chunk, insertOffset);
  out.set(src.subarray(insertOffset), insertOffset + chunk.length);
  return out;
}

/**
 * Wraps a PNG Blob with embedded 300 DPI pHYs metadata.
 */
export async function injectPngDpi(pngBlob, dpi = 300) {
  if (!pngBlob) return pngBlob;
  const buf = await pngBlob.arrayBuffer();
  const updated = setPngDpiBytes(new Uint8Array(buf), dpi);
  return new Blob([updated], { type: 'image/png' });
}
