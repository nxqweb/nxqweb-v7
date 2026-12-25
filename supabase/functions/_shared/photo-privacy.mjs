// Takes the hidden details out of a photo without touching the picture itself: where it was taken (GPS), when, with which phone, the owner's name, the small preview,
// and anything glued on after the picture's end. Used in the browser before an upload (src/lib/photoPrivacy.ts), by the file safety check after a clean scan
// (_shared/file-check.ts) and once more by the website builder. Pure functions: no network, no storage, no canvas.
//
// How: the file is read piece by piece and rebuilt from a short list of pieces a browser needs to draw it. Everything not on that list is left out, so a new kind of
// hidden detail is dropped by default. Kept on purpose: the color profile (colors would change without it) and which way up the photo is (it would lie on its side).
// A file that cannot be read as a complete JPEG, PNG, WebP or GIF gives null; the callers treat that as "not a usable photo", never as "clean".

const KINDS = Object.freeze({ jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" });
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_KEEP = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "cHRM", "gAMA", "iCCP", "sBIT", "sRGB", "bKGD", "pHYs", "hIST", "cICP", "mDCV", "cLLI", "acTL", "fcTL", "fdAT"]);
const WEBP_KEEP = new Set(["VP8X", "VP8 ", "VP8L", "ALPH", "ANIM", "ANMF", "ICCP"]);
const GIF_APPS = new Set(["NETSCAPE2.0", "ANIMEXTS1.0", "ICCRGBG1012"]);

/** @param {Uint8Array} bytes @param {number} at @param {number} length */
const text = (bytes, at, length) => String.fromCharCode(...bytes.subarray(at, at + length));

/** @param {(Uint8Array | number[])[]} parts */
function join(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

/** What the bytes really are, never what the file name says. @param {Uint8Array} bytes @returns {string | null} */
export function photoKind(bytes) {
  if (!bytes || bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return KINDS.jpeg;
  if (PNG_SIGNATURE.every((value, index) => bytes[index] === value)) return KINDS.png;
  if (text(bytes, 0, 4) === "RIFF" && text(bytes, 8, 4) === "WEBP") return KINDS.webp;
  if (text(bytes, 0, 6) === "GIF87a" || text(bytes, 0, 6) === "GIF89a") return KINDS.gif;
  return null;
}

/** The two facts needed from the photo's details block: which way up it is, and whether it holds a place. Odd input means "upright, no place".
 * @param {Uint8Array} block */
function readExif(block) {
  const none = { orientation: 1, location: false };
  const start = text(block, 0, 4) === "Exif" ? 6 : 0;
  const tiff = block.subarray(start);
  if (tiff.length < 14) return none;
  const order = text(tiff, 0, 2);
  if (order !== "II" && order !== "MM") return none;
  const little = order === "II";
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const directory = view.getUint32(4, little);
  if (directory + 2 > tiff.length) return none;
  const found = { ...none };
  const count = view.getUint16(directory, little);
  for (let i = 0; i < count; i += 1) {
    const at = directory + 2 + i * 12;
    if (at + 12 > tiff.length) break;
    const tag = view.getUint16(at, little);
    if (tag === 0x0112) { const value = view.getUint16(at + 8, little); if (value >= 1 && value <= 8) found.orientation = value; }
    if (tag === 0x8825) found.location = true;
  }
  return found;
}
/** @param {Uint8Array} block */
const textHoldsPlace = (block) => { let s = ""; for (let i = 0; i < block.length; i += 8192) s += text(block, i, Math.min(8192, block.length - i)); return /GPSL(?:atitude|ongitude)|location\.ISO6709/i.test(s); };

/** A details block that says only which way up the photo is. @param {number} orientation */
const uprightNote = (orientation) => [0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0];

/** @param {Uint8Array} bytes @param {Uint8Array[]} dropped */
function rebuildJpeg(bytes, dropped) {
  /** @type {(Uint8Array | number[])[]} */ const head = [];
  /** @type {(Uint8Array | number[])[]} */ const body = [];
  let at = 2, orientation = 1, location = false, size = false, scan = false, ended = false;
  while (at < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    while (at < bytes.length && bytes[at] === 0xff) at += 1; // fill bytes are allowed before a marker
    const marker = bytes[at]; at += 1;
    if (marker === undefined) { ended = scan; break; }
    if (marker === 0xd9) { ended = true; dropped.push(bytes.subarray(at)); break; } // the end of the picture: whatever follows (a hidden video, a second photo, anything glued on) is left out
    if (marker === 0 || marker === 0x01 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) return null;
    if (at + 2 > bytes.length) return null;
    const length = (bytes[at] << 8) | bytes[at + 1];
    const end = at + length;
    if (length < 2 || end > bytes.length) return null;
    const data = bytes.subarray(at + 2, end);
    if (marker === 0xe0) {
      if (text(data, 0, 5) === "JFIF\0" && data.length >= 14 && head.length === 0) head.push([0xff, 0xe0, 0, 16], data.subarray(0, 12), [0, 0]); // without its small preview
    } else if (marker === 0xe1) {
      if (text(data, 0, 6) === "Exif\0\0") { const found = readExif(data); if (orientation === 1) orientation = found.orientation; location = location || found.location; }
      else location = location || textHoldsPlace(data);
      dropped.push(data);
    } else if ((marker === 0xe2 && text(data, 0, 12) === "ICC_PROFILE\0") || (marker === 0xee && text(data, 0, 5) === "Adobe")
      || marker === 0xdb || marker === 0xc4 || marker === 0xdd || (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc8)) {
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xcc) size = true;
      body.push([0xff, marker], bytes.subarray(at, end));
    } else if (marker === 0xda) {
      if (!size) return null;
      scan = true;
      // The picture data runs until the next real marker. A lone 0xff in it is always followed by 0 (or a restart marker), so nothing else can hide in there.
      let stop = end;
      for (;;) {
        stop = bytes.indexOf(0xff, stop);
        if (stop < 0 || stop + 1 >= bytes.length) { stop = bytes.length; break; }
        const next = bytes[stop + 1];
        if (next === 0 || (next >= 0xd0 && next <= 0xd7)) stop += 2;
        else if (next === 0xff) stop += 1;
        else break;
      }
      body.push([0xff, 0xda], bytes.subarray(at, stop));
      at = stop;
      if (at >= bytes.length) ended = true; // cut off right at the end: browsers still draw it, so it gets a proper ending
      continue;
    } else dropped.push(data);
    at = end;
  }
  if (!size || !scan || !ended) return null;
  const note = orientation > 1 ? [[0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0], uprightNote(orientation)] : [];
  return { bytes: join([[0xff, 0xd8], ...head, ...note, ...body, [0xff, 0xd9]]), location };
}

/** @param {Uint8Array | number[]} bytes */
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}
/** @param {number} value */
const big32 = (value) => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
/** @param {number} value */
const little32 = (value) => [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255];

/** @param {Uint8Array} bytes @param {Uint8Array[]} dropped */
function rebuildPng(bytes, dropped) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  /** @type {(Uint8Array | number[])[]} */ const kept = [];
  let at = 8, orientation = 1, location = false, data = false, first = true;
  while (at + 12 <= bytes.length) {
    const length = view.getUint32(at), name = text(bytes, at + 4, 4), end = at + 12 + length;
    if (end > bytes.length || first !== (name === "IHDR")) return null;
    const content = bytes.subarray(at + 8, at + 8 + length);
    if (name === "eXIf") { const found = readExif(content); orientation = found.orientation; location = location || found.location; }
    else if (name === "tEXt" || name === "iTXt") location = location || textHoldsPlace(content);
    if (PNG_KEEP.has(name)) kept.push(bytes.subarray(at, end)); else dropped.push(content);
    if (name === "IDAT") data = true;
    if (name === "IEND") {
      if (!data) return null;
      dropped.push(bytes.subarray(end));
      if (orientation > 1) { const chunk = [0x65, 0x58, 0x49, 0x66, ...uprightNote(orientation)]; kept.splice(1, 0, [...big32(chunk.length - 4), ...chunk, ...big32(crc32(chunk))]); }
      return { bytes: join([PNG_SIGNATURE, ...kept]), location };
    }
    first = false;
    at = end;
  }
  return null;
}

/** @param {Uint8Array} bytes @param {Uint8Array[]} dropped */
function rebuildWebp(bytes, dropped) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const total = view.getUint32(4, true) + 8;
  if (total > bytes.length) return null;
  /** @type {(Uint8Array | number[])[]} */ const kept = [];
  /** @type {Uint8Array | null} */ let header = null;
  let at = 12, orientation = 1, location = false, picture = false;
  while (at + 8 <= total) {
    const name = text(bytes, at, 4), length = view.getUint32(at + 4, true), end = at + 8 + length;
    if (end > total) return null;
    const content = bytes.subarray(at + 8, end);
    if (name === "EXIF") { const found = readExif(content); orientation = found.orientation; location = location || found.location; }
    else if (name === "XMP ") location = location || textHoldsPlace(content);
    else if (WEBP_KEEP.has(name)) {
      if (name === "VP8 " || name === "VP8L" || name === "ANMF") picture = true;
      if (name === "VP8X") { if (length < 10) return null; header = content.slice(); header[0] &= ~0x0c; kept.push(bytes.subarray(at, at + 8), header); }
      else kept.push(bytes.subarray(at, end));
      if (length % 2) kept.push([0]);
    }
    if (!WEBP_KEEP.has(name)) dropped.push(content);
    at = end + (length % 2);
  }
  if (!picture) return null;
  dropped.push(bytes.subarray(total));
  if (orientation > 1 && header) { header[0] |= 0x08; const note = uprightNote(orientation); kept.push([0x45, 0x58, 0x49, 0x46, ...little32(note.length), ...note]); }
  const inside = join(kept);
  return { bytes: join([[0x52, 0x49, 0x46, 0x46, ...little32(inside.length + 4), 0x57, 0x45, 0x42, 0x50], inside]), location };
}

/** @param {Uint8Array} bytes @param {Uint8Array[]} dropped */
function rebuildGif(bytes, dropped) {
  if (bytes.length < 14) return null;
  const table = (/** @type {number} */ flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  const blocksEnd = (/** @type {number} */ from) => { let p = from; while (p < bytes.length && bytes[p] !== 0) p += bytes[p] + 1; return p < bytes.length ? p + 1 : -1; };
  let at = 13 + table(bytes[10]), location = false, picture = false;
  if (at > bytes.length) return null;
  const kept = [bytes.subarray(0, at)];
  while (at < bytes.length) {
    const kind = bytes[at];
    if (kind === 0x3b) { dropped.push(bytes.subarray(at + 1)); break; }
    if (kind === 0x21) {
      const label = bytes[at + 1], end = blocksEnd(at + 2);
      if (end < 0) return null;
      if (label === 0xf9 || (label === 0xff && GIF_APPS.has(text(bytes, at + 3, 11)))) kept.push(bytes.subarray(at, end));
      else { location = location || textHoldsPlace(bytes.subarray(at, end)); dropped.push(bytes.subarray(at, end)); }
      at = end;
    } else if (kind === 0x2c) {
      if (at + 10 > bytes.length) return null;
      const end = blocksEnd(at + 11 + table(bytes[at + 9]));
      if (end < 0) return null;
      kept.push(bytes.subarray(at, end));
      picture = true;
      at = end;
    } else return null;
  }
  return picture ? { bytes: join([...kept, [0x3b]]), location } : null;
}

/**
 * The same picture without its hidden details, or null when the bytes are not a complete JPEG, PNG, WebP or GIF.
 * `changed` false means there was nothing to remove (the bytes are identical). `location` says a place was found and removed.
 * `dropped` holds the removed pieces, so the file check can look for hidden instructions in them (_shared/hidden-instructions.mjs).
 * @param {Uint8Array} bytes
 * @returns {{ kind: string, bytes: Uint8Array, changed: boolean, location: boolean, dropped: Uint8Array[] } | null}
 */
export function removePhotoDetails(bytes) {
  const kind = photoKind(bytes);
  if (!kind) return null;
  /** @type {Uint8Array[]} */ const dropped = [];
  try {
    const built = kind === KINDS.jpeg ? rebuildJpeg(bytes, dropped) : kind === KINDS.png ? rebuildPng(bytes, dropped) : kind === KINDS.webp ? rebuildWebp(bytes, dropped) : rebuildGif(bytes, dropped);
    if (!built) return null;
    const changed = built.bytes.length !== bytes.length || built.bytes.some((value, index) => value !== bytes[index]);
    return { kind, bytes: built.bytes, changed, location: built.location, dropped };
  } catch { return null; } // a broken file must never crash an upload page or the worker
}
