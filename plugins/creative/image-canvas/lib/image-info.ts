// Reads an image's type and pixel size from its first bytes, so the canvas can
// lay a node out at the right aspect ratio without decoding the image.

export interface ImageInfo {
  mime: string;
  ext: string;
  width: number | null;
  height: number | null;
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0) {
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

function ascii(bytes: Uint8Array, offset: number, length: number) {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

function jpegSize(bytes: Uint8Array): [number, number] | null {
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1]!;
    // SOF0..SOF15 carry the frame size, except DHT (C4), JPG (C8) and DAC (CC).
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      const height = (bytes[offset + 5]! << 8) | bytes[offset + 6]!;
      const width = (bytes[offset + 7]! << 8) | bytes[offset + 8]!;
      return [width, height];
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    offset += 2 + ((bytes[offset + 2]! << 8) | bytes[offset + 3]!);
  }
  return null;
}

function webpSize(bytes: Uint8Array): [number, number] | null {
  const chunk = ascii(bytes, 12, 4);
  if (chunk === "VP8X") {
    const width = 1 + (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16));
    const height = 1 + (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16));
    return [width, height];
  }
  if (chunk === "VP8 ") {
    const width = (bytes[26]! | (bytes[27]! << 8)) & 0x3fff;
    const height = (bytes[28]! | (bytes[29]! << 8)) & 0x3fff;
    return [width, height];
  }
  if (chunk === "VP8L") {
    const bits =
      bytes[21]! | (bytes[22]! << 8) | (bytes[23]! << 16) | (bytes[24]! << 24);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  return null;
}

/** The image's type and size, or null when the bytes are not a known image. */
export function imageInfo(bytes: Uint8Array): ImageInfo | null {
  const size = (pair: [number, number] | null) =>
    pair && pair[0] > 0 && pair[1] > 0
      ? { width: pair[0], height: pair[1] }
      : { width: null, height: null };

  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const pair: [number, number] | null =
      bytes.length >= 24 ? [view.getUint32(16), view.getUint32(20)] : null;
    return { mime: "image/png", ext: "png", ...size(pair) };
  }
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return { mime: "image/jpeg", ext: "jpg", ...size(jpegSize(bytes)) };
  }
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return { mime: "image/webp", ext: "webp", ...size(webpSize(bytes)) };
  }
  if (ascii(bytes, 0, 4) === "GIF8") {
    const pair: [number, number] = [
      bytes[6]! | (bytes[7]! << 8),
      bytes[8]! | (bytes[9]! << 8),
    ];
    return { mime: "image/gif", ext: "gif", ...size(pair) };
  }
  const head = ascii(bytes, 0, Math.min(bytes.length, 256)).trimStart();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) {
    return { mime: "image/svg+xml", ext: "svg", width: null, height: null };
  }
  return null;
}
