export const MAX_PHOTO_BYTES = 3 * 1024 * 1024; // 3 MB decoded (~4 MB base64, fits Vercel 4.5 MB body cap)
export const MAX_IMAGE_BYTES = MAX_PHOTO_BYTES;
export const MAX_VOICE_BYTES = 2 * 1024 * 1024; // 2 MB
export const ACCEPTED_VOICE_MIMES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/ogg",
  "audio/wav",
  "audio/wave",
]);

export type DetectedImageFormat = "jpeg" | "png" | "webp" | "unknown";

export function detectImageMagicBytes(buf: Buffer): DetectedImageFormat {
  if (buf.length < 12) return "unknown";
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "jpeg";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "png";
  }
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return "webp";
  }
  return "unknown";
}

/**
 * Pure-JS EXIF / GPS / XMP / Comment metadata stripper for JPEG buffers.
 * Removes APP1 (0xFFE1 - EXIF/GPS/XMP), APP2..APP15 (0xFFE2..0xFFEF), and COM (0xFFFE) segments
 * while preserving SOI, APP0 (JFIF), DQT, DHT, SOF, SOS, and image scan data.
 * Handles JPEG 0xFF marker fill bytes per ITU-T T.81.
 */
export function stripJpegMetadata(buf: Buffer): { cleaned: Buffer; strippedSegments: number } {
  if (detectImageMagicBytes(buf) !== "jpeg") {
    return { cleaned: buf, strippedSegments: 0 };
  }

  const chunks: Buffer[] = [buf.subarray(0, 2)]; // SOI 0xFF 0xD8
  let offset = 2;
  let strippedSegments = 0;

  while (offset < buf.length) {
    if (buf[offset] !== 0xff) {
      // Reached entropy-coded scan data or non-marker; copy remainder verbatim
      chunks.push(buf.subarray(offset));
      break;
    }

    // Skip optional 0xFF marker fill bytes
    let markerOffset = offset + 1;
    while (markerOffset < buf.length && buf[markerOffset] === 0xff) {
      markerOffset += 1;
    }
    if (markerOffset >= buf.length) {
      chunks.push(buf.subarray(offset));
      break;
    }

    const marker = buf[markerOffset];

    // Stuffed 0xFF 0x00
    if (marker === 0x00) {
      chunks.push(buf.subarray(offset, markerOffset + 1));
      offset = markerOffset + 1;
      continue;
    }

    // Start of Scan (0xDA) or End of Image (0xD9): copy remainder intact
    if (marker === 0xda || marker === 0xd9) {
      chunks.push(buf.subarray(offset));
      break;
    }

    // Standalone markers without length (TEM, RST0..RST7)
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      chunks.push(buf.subarray(offset, markerOffset + 1));
      offset = markerOffset + 1;
      continue;
    }

    if (markerOffset + 2 >= buf.length) {
      chunks.push(buf.subarray(offset));
      break;
    }

    const segmentLength = buf.readUInt16BE(markerOffset + 1);
    const segmentEnd = markerOffset + 1 + segmentLength;
    if (segmentLength < 2 || segmentEnd > buf.length) {
      chunks.push(buf.subarray(offset));
      break;
    }

    // Strip APP1 (EXIF/GPS/XMP), APP2-APP15, and COM (0xFE)
    const isMetadataSegment = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (isMetadataSegment) {
      strippedSegments += 1;
    } else {
      chunks.push(Buffer.from([0xff, marker]), buf.subarray(markerOffset + 1, segmentEnd));
    }

    offset = segmentEnd;
  }

  return { cleaned: Buffer.concat(chunks), strippedSegments };
}

/**
 * Strips PNG eXIf, tEXt, iTXt, and zTXt metadata chunks.
 */
export function stripPngMetadata(buf: Buffer): { cleaned: Buffer; strippedSegments: number } {
  if (detectImageMagicBytes(buf) !== "png") {
    return { cleaned: buf, strippedSegments: 0 };
  }

  const chunks: Buffer[] = [buf.subarray(0, 8)];
  let offset = 8;
  let strippedSegments = 0;
  const stripTypes = new Set(["eXIf", "tEXt", "iTXt", "zTXt"]);

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString("ascii");
    const totalChunkSize = 12 + length;
    if (offset + totalChunkSize > buf.length) {
      chunks.push(buf.subarray(offset));
      break;
    }

    if (stripTypes.has(type)) {
      strippedSegments += 1;
    } else {
      chunks.push(buf.subarray(offset, offset + totalChunkSize));
    }
    offset += totalChunkSize;
  }

  return { cleaned: Buffer.concat(chunks), strippedSegments };
}

/**
 * Strips WebP EXIF and XMP metadata chunks, clears EXIF (0x08) and XMP (0x04) flags
 * in VP8X when present, and updates the RIFF payload size at bytes 4..7.
 */
export function stripWebpMetadata(buf: Buffer): { cleaned: Buffer; strippedSegments: number } {
  if (detectImageMagicBytes(buf) !== "webp") {
    return { cleaned: buf, strippedSegments: 0 };
  }

  const chunks: Buffer[] = [Buffer.from(buf.subarray(0, 12))];
  let offset = 12;
  let strippedSegments = 0;

  while (offset + 8 <= buf.length) {
    const fourCC = buf.subarray(offset, offset + 4).toString("ascii");
    const chunkSize = buf.readUInt32LE(offset + 4);
    const paddedSize = chunkSize + (chunkSize & 1);
    const totalChunkBytes = 8 + paddedSize;

    if (offset + 8 + chunkSize > buf.length) {
      chunks.push(buf.subarray(offset));
      break;
    }

    const endOffset = Math.min(buf.length, offset + totalChunkBytes);

    if (fourCC === "EXIF" || fourCC === "XMP ") {
      strippedSegments += 1;
    } else if (fourCC === "VP8X" && chunkSize >= 1) {
      const vp8xCopy = Buffer.from(buf.subarray(offset, endOffset));
      // Clear EXIF (0x08) and XMP (0x04) feature flags in VP8X flags byte 0
      vp8xCopy[8] = vp8xCopy[8] & ~(0x08 | 0x04);
      chunks.push(vp8xCopy);
    } else {
      chunks.push(buf.subarray(offset, endOffset));
    }

    offset = endOffset;
  }

  const cleaned = Buffer.concat(chunks);
  cleaned.writeUInt32LE(cleaned.length - 8, 4);
  return { cleaned, strippedSegments };
}

export function sanitizeBase64Image(base64Input: string): {
  ok: true;
  buffer: Buffer;
  mimeType: string;
  cleanedBase64: string;
  strippedSegments: number;
} | {
  ok: false;
  error: string;
  status: number;
} {
  const cleanedStr = base64Input.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "").trim();
  if (!cleanedStr) {
    return { ok: false, error: "Empty image payload.", status: 400 };
  }

  const compact = cleanedStr.replace(/[\r\n]/g, "");
  if (compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) {
    return { ok: false, error: "Malformed base64 image payload.", status: 400 };
  }

  let buf: Buffer;
  try {
    buf = Buffer.from(compact, "base64");
  } catch {
    return { ok: false, error: "Malformed base64 image payload.", status: 400 };
  }

  if (buf.length > MAX_PHOTO_BYTES) {
    return {
      ok: false,
      error: "Image exceeds the 3 MB upload limit. Please compress or choose a smaller photo.",
      status: 413,
    };
  }

  const format = detectImageMagicBytes(buf);
  if (format === "unknown") {
    return {
      ok: false,
      error: "Unsupported or corrupted image file. Only JPEG, PNG, and WebP photos are accepted.",
      status: 415,
    };
  }

  let cleaned = buf;
  let strippedSegments = 0;

  if (format === "jpeg") {
    const res = stripJpegMetadata(buf);
    cleaned = res.cleaned;
    strippedSegments = res.strippedSegments;
  } else if (format === "png") {
    const res = stripPngMetadata(buf);
    cleaned = res.cleaned;
    strippedSegments = res.strippedSegments;
  } else if (format === "webp") {
    const res = stripWebpMetadata(buf);
    cleaned = res.cleaned;
    strippedSegments = res.strippedSegments;
  }

  const mimeType = format === "jpeg" ? "image/jpeg" : format === "png" ? "image/png" : "image/webp";
  return {
    ok: true,
    buffer: cleaned,
    mimeType,
    cleanedBase64: cleaned.toString("base64"),
    strippedSegments,
  };
}

export function validateVoiceMagicBytes(buf: Buffer, baseMime: string): boolean {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return false;
  const normalized = baseMime.split(";")[0]?.trim().toLowerCase() ?? "";

  if (normalized === "audio/webm") {
    // EBML header: 1A 45 DF A3
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }

  if (normalized === "audio/wav" || normalized === "audio/wave") {
    // RIFF....WAVE
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WAVE"
    );
  }

  if (normalized === "audio/ogg") {
    // OggS
    return buf.subarray(0, 4).toString("ascii") === "OggS";
  }

  if (normalized === "audio/mp4" || normalized === "audio/m4a" || normalized === "audio/x-m4a") {
    // ISO Base Media File Format: ....ftyp
    return buf.length >= 8 && buf.subarray(4, 8).toString("ascii") === "ftyp";
  }

  return false;
}
