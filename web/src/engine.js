import { PDFDocument, PDFName, PDFRawStream, PDFArray, decodePDFRawStream } from "pdf-lib";
import { Buffer } from "buffer";
import jpeg from "jpeg-js";

if (typeof globalThis.Buffer === "undefined") globalThis.Buffer = Buffer;
import pako from "pako";
import { LEVELS } from "./levels.js";
import { outputName } from "./names.js";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

if (typeof WorkerGlobalScope !== "undefined" && pdfjs.GlobalWorkerOptions) {
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("./pdf.worker.mjs", import.meta.url).href;
}

export { outputName };

const PDF_HEADER = [0x25, 0x50, 0x44, 0x46]; // %PDF

export class CompressionError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export function savingsPercent(originalBytes, compressedBytes) {
  return (100 * (originalBytes - compressedBytes)) / originalBytes;
}

export async function compressPdf(bytes, levelId, options = {}) {
  const level = LEVELS[levelId];
  if (!level) throw new CompressionError("invalidPDF");
  const input = asBytes(bytes);
  throwIfCancelled(options.signal);
  if (!input.length) throw new CompressionError("invalidPDF");
  if (!hasPdfHeader(input)) throw new CompressionError("invalidPDF");

  let document;
  try {
    document = await PDFDocument.load(input, {
      ignoreEncryption: false,
      updateMetadata: false,
      throwOnInvalidObject: false,
    });
  } catch (error) {
    if (isEncryptedError(error) || hasEncryptDictionary(input)) {
      throw new CompressionError("encryptedPDF");
    }
    throw new CompressionError("invalidPDF");
  }
  if (document.isEncrypted) throw new CompressionError("encryptedPDF");
  try {
    if (document.getPageCount() < 1) throw new CompressionError("invalidPDF");
  } catch (error) {
    if (error instanceof CompressionError) throw error;
    throw new CompressionError("invalidPDF");
  }

  const before = await snapshot(document, input, options);
  throwIfCancelled(options.signal);

  let placements = new Map();
  try {
    placements = collectPlacements(document);
  } catch {
    placements = new Map();
  }
  let changed = 0;
  for (const [ref, object] of document.context.enumerateIndirectObjects()) {
    throwIfCancelled(options.signal);
    if (!(object instanceof PDFRawStream)) continue;
    if (nameOf(object.dict, "Subtype") !== "Image") continue;
    const placement = placements.get(ref.tag) || null;
    const replaced = recompressImage(document, object, placement, level);
    if (replaced) changed += 1;
    options.onImage?.(changed);
  }

  if (!changed) {
    return { kind: "noReduction", originalBytes: input.length };
  }

  throwIfCancelled(options.signal);
  let output;
  try {
    output = await document.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
  } catch {
    throw new CompressionError("cannotSave");
  }
  if (!output?.length) throw new CompressionError("cannotSave");
  if (output.length >= input.length) {
    return { kind: "noReduction", originalBytes: input.length };
  }

  let rewritten;
  try {
    rewritten = await PDFDocument.load(output, { ignoreEncryption: false, updateMetadata: false });
  } catch {
    throw new CompressionError("cannotPreservePages");
  }
  if (rewritten.isEncrypted || rewritten.getPageCount() !== before.pages.length) {
    throw new CompressionError("cannotPreservePages");
  }
  const after = await snapshot(rewritten, output, options);
  if (!sameDocument(before, after)) throw new CompressionError("cannotPreservePages");

  return {
    kind: "saved",
    bytes: output,
    originalBytes: input.length,
    compressedBytes: output.length,
    savingsPercent: savingsPercent(input.length, output.length),
    pages: after.pages.length,
  };
}

export async function compressBatch(files, levelId, options = {}) {
  const results = [];
  for (const file of files) {
    if (options.signal?.aborted) break;
    let outcome;
    try {
      throwIfCancelled(options.signal);
      const compressed = await compressPdf(file.bytes, levelId, options);
      if (compressed.kind === "saved") {
        outcome = {
          status: "saved",
          name: outputName(file.name, options.usedNames),
          bytes: compressed.bytes,
          originalBytes: compressed.originalBytes,
          compressedBytes: compressed.compressedBytes,
          savingsPercent: compressed.savingsPercent,
        };
      } else {
        outcome = { status: "noReduction", originalBytes: compressed.originalBytes };
      }
    } catch (error) {
      if (error?.name === "AbortError" || options.signal?.aborted) break;
      const code = error instanceof CompressionError ? error.code : "cannotSave";
      outcome = { status: "error", code };
    }
    const result = { id: file.id, name: file.name, outcome };
    results.push(result);
    await options.onResult?.(result);
  }
  return { results, cancelledCount: files.length - results.length };
}

function recompressImage(document, stream, placement, level) {
  const dict = stream.dict;
  if (dict.lookup(PDFName.of("ImageMask"))?.asBoolean?.()) return false;
  if (nameOf(dict, "Subtype") !== "Image") return false;
  const width = numberOf(dict, "Width");
  const height = numberOf(dict, "Height");
  const bits = numberOf(dict, "BitsPerComponent") ?? 8;
  if (!width || !height || ![1, 2, 4, 8, 16].includes(bits)) return false;
  if (width * height > 40_000_000) return false;

  const filters = filterNames(dict);
  const color = colorKind(document, dict);
  if (!color) return false;
  if (color.kind === "indexed") {
    return recompressIndexed(document, stream, width, height, bits, filters);
  }
  if (color.kind === "cmyk") {
    return recompressCmyk(document, stream, placement, level, width, height, bits, filters);
  }

  let rgba;
  try {
    rgba = decodeImage(stream, filters, color, width, height, bits);
  } catch {
    return false;
  }
  if (!rgba) return false;
  applyDecode(rgba, dict, color);

  const target = targetSize(width, height, placement, level);
  if (filters.length === 1 && filters[0] === "DCTDecode" && target.width === width && target.height === height) {
    return false;
  }
  const pixels = target.width === width && target.height === height
    ? rgba
    : resizeRgba(rgba, width, height, target.width, target.height);
  let encoded;
  try {
    encoded = jpeg.encode({ data: pixels, width: target.width, height: target.height }, level.quality).data;
  } catch {
    return false;
  }
  if (!encoded?.length || encoded.length >= stream.contents.length) return false;

  const mask = dict.lookup(PDFName.of("SMask"));
  if (mask) {
    const scaled = rescaleMask(document, mask, width, height, target.width, target.height);
    if (!scaled) return false;
  }

  stream.contents = encoded;
  dict.set(PDFName.of("Length"), document.context.obj(encoded.length));
  dict.set(PDFName.of("Filter"), PDFName.of("DCTDecode"));
  dict.set(PDFName.of("Width"), document.context.obj(target.width));
  dict.set(PDFName.of("Height"), document.context.obj(target.height));
  dict.set(PDFName.of("BitsPerComponent"), document.context.obj(8));
  dict.set(PDFName.of("ColorSpace"), color.icc && color.kind === "rgb" ? color.space : PDFName.of("DeviceRGB"));
  dict.delete(PDFName.of("DecodeParms"));
  dict.delete(PDFName.of("Decode"));
  return true;
}

function recompressCmyk(document, stream, placement, level, width, height, bits, filters) {
  if (bits !== 8) return false;
  if (dictHasMask(stream.dict)) return false;
  if (filters.length === 1 && filters[0] === "DCTDecode") return false;
  if (filters.some((filter) => filter !== "FlateDecode" && filter !== "LZWDecode" && filter !== "ASCII85Decode" && filter !== "ASCIIHexDecode" && filter !== "RunLengthDecode")) {
    return false;
  }
  let samples;
  try {
    const decoded = filters.length ? decodePDFRawStream(stream).decode() : stream.contents;
    samples = bits === 8 && filters.length ? undoPredictor(decoded, stream.dict, width, 4) : decoded;
  } catch {
    return false;
  }
  if (!samples || samples.length < width * height * 4) return false;
  samples = applyCmykDecode(samples.subarray(0, width * height * 4), stream.dict);
  const target = targetSize(width, height, placement, level);
  if (target.width === width && target.height === height) return false;
  const resized = resizeCmyk(samples, width, height, target.width, target.height);
  const deflated = pako.deflate(resized);
  if (!deflated.length || deflated.length >= stream.contents.length) return false;
  stream.contents = deflated;
  const dict = stream.dict;
  dict.set(PDFName.of("Length"), document.context.obj(deflated.length));
  dict.set(PDFName.of("Filter"), PDFName.of("FlateDecode"));
  dict.set(PDFName.of("Width"), document.context.obj(target.width));
  dict.set(PDFName.of("Height"), document.context.obj(target.height));
  dict.set(PDFName.of("BitsPerComponent"), document.context.obj(8));
  dict.set(PDFName.of("ColorSpace"), PDFName.of("DeviceCMYK"));
  dict.delete(PDFName.of("DecodeParms"));
  dict.delete(PDFName.of("Decode"));
  return true;
}

function dictHasMask(dict) {
  return Boolean(dict.lookup(PDFName.of("SMask")) || dict.lookup(PDFName.of("Mask")));
}

function applyCmykDecode(samples, dict) {
  const decode = dict.lookup(PDFName.of("Decode"));
  if (!(decode instanceof PDFArray) || decode.size() < 8) return samples;
  const output = samples.slice();
  for (let channel = 0; channel < 4; channel += 1) {
    const min = decode.lookup(channel * 2).asNumber();
    const max = decode.lookup(channel * 2 + 1).asNumber();
    if (min === 0 && max === 1) continue;
    for (let index = channel; index < output.length; index += 4) {
      const value = output[index] / 255;
      output[index] = Math.round(255 * (min + value * (max - min)));
    }
  }
  return output;
}

function resizeCmyk(source, width, height, targetWidth, targetHeight) {
  const output = new Uint8Array(targetWidth * targetHeight * 4);
  for (let y = 0; y < targetHeight; y += 1) {
    const srcY = ((y + 0.5) * height) / targetHeight - 0.5;
    const y0 = clamp(Math.floor(srcY), 0, height - 1);
    const y1 = clamp(y0 + 1, 0, height - 1);
    const fy = srcY - y0;
    for (let x = 0; x < targetWidth; x += 1) {
      const srcX = ((x + 0.5) * width) / targetWidth - 0.5;
      const x0 = clamp(Math.floor(srcX), 0, width - 1);
      const x1 = clamp(x0 + 1, 0, width - 1);
      const fx = srcX - x0;
      const dest = (y * targetWidth + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        const p00 = source[(y0 * width + x0) * 4 + channel];
        const p10 = source[(y0 * width + x1) * 4 + channel];
        const p01 = source[(y1 * width + x0) * 4 + channel];
        const p11 = source[(y1 * width + x1) * 4 + channel];
        const top = p00 + (p10 - p00) * fx;
        const bottom = p01 + (p11 - p01) * fx;
        output[dest + channel] = Math.round(top + (bottom - top) * fy);
      }
    }
  }
  return output;
}

function recompressIndexed(document, stream, width, height, bits, filters) {
  if (bits === 16) return false;
  if (filters.some((filter) => filter !== "FlateDecode" && filter !== "LZWDecode" && filter !== "ASCII85Decode" && filter !== "ASCIIHexDecode" && filter !== "RunLengthDecode")) {
    return false;
  }
  let indices;
  try {
    const decoded = filters.length ? decodePDFRawStream(stream).decode() : stream.contents;
    const raw = bits === 8 && filters.length ? undoPredictor(decoded, stream.dict, width, 1) : decoded;
    indices = unpackIndices(raw, width, height, bits);
  } catch {
    return false;
  }
  if (!indices) return false;
  const packed = packIndices(indices, width, height, bits);
  const deflated = pako.deflate(packed);
  if (!deflated.length || deflated.length >= stream.contents.length) return false;
  stream.contents = deflated;
  const dict = stream.dict;
  dict.set(PDFName.of("Length"), document.context.obj(deflated.length));
  dict.set(PDFName.of("Filter"), PDFName.of("FlateDecode"));
  dict.set(PDFName.of("Width"), document.context.obj(width));
  dict.set(PDFName.of("Height"), document.context.obj(height));
  dict.set(PDFName.of("BitsPerComponent"), document.context.obj(bits));
  dict.delete(PDFName.of("DecodeParms"));
  return true;
}

function decodeImage(stream, filters, color, width, height, bits) {
  if (filters.length === 1 && filters[0] === "DCTDecode") {
    if (bits !== 8 || color.kind === "cmyk") return null;
    const decoded = jpeg.decode(stream.contents, { useTArray: true, formatAsRGBA: true, tolerantDecoding: true });
    if (decoded.width !== width || decoded.height !== height) return null;
    return decoded.data;
  }
  if (filters.some((filter) => filter !== "FlateDecode" && filter !== "LZWDecode" && filter !== "ASCII85Decode" && filter !== "ASCIIHexDecode" && filter !== "RunLengthDecode")) {
    return null;
  }
  const components = color.components;
  const decoded = filters.length ? decodePDFRawStream(stream).decode() : stream.contents;
  const raw = bits === 8 && filters.length
    ? undoPredictor(decoded, stream.dict, width, components)
    : decoded;
  return samplesToRgba(raw, color, width, height, bits);
}

function undoPredictor(data, dict, width, colors) {
  let parms = dict.lookup(PDFName.of("DecodeParms")) || dict.lookup(PDFName.of("DP"));
  if (parms instanceof PDFArray) parms = parms.lookup(parms.size() - 1);
  const predictor = parms?.lookup?.(PDFName.of("Predictor"))?.asNumber?.() ?? 1;
  if (predictor <= 1) return data;
  const columns = parms.lookup(PDFName.of("Columns"))?.asNumber?.() ?? width;
  const bits = parms.lookup(PDFName.of("BitsPerComponent"))?.asNumber?.() ?? 8;
  if (bits !== 8) throw new Error("predictor");
  const rowLength = columns * colors;
  if (predictor === 2) {
    const output = data.slice();
    for (let row = 0; row < Math.floor(output.length / rowLength); row += 1) {
      const start = row * rowLength;
      for (let index = colors; index < rowLength; index += 1) {
        output[start + index] = (output[start + index] + output[start + index - colors]) & 255;
      }
    }
    return output;
  }
  if (predictor < 10) throw new Error("predictor");
  const rows = Math.floor(data.length / (rowLength + 1));
  const output = new Uint8Array(rows * rowLength);
  let previous = new Uint8Array(rowLength);
  for (let row = 0; row < rows; row += 1) {
    const filter = data[row * (rowLength + 1)];
    const source = data.subarray(row * (rowLength + 1) + 1, row * (rowLength + 1) + 1 + rowLength);
    const dest = output.subarray(row * rowLength, row * rowLength + rowLength);
    for (let index = 0; index < rowLength; index += 1) {
      const left = index >= colors ? dest[index - colors] : 0;
      const up = previous[index];
      const upLeft = index >= colors ? previous[index - colors] : 0;
      const raw = source[index];
      if (filter === 0) dest[index] = raw;
      else if (filter === 1) dest[index] = (raw + left) & 255;
      else if (filter === 2) dest[index] = (raw + up) & 255;
      else if (filter === 3) dest[index] = (raw + Math.floor((left + up) / 2)) & 255;
      else if (filter === 4) dest[index] = (raw + paeth(left, up, upLeft)) & 255;
      else throw new Error("predictor");
    }
    previous = dest;
  }
  return output;
}

function paeth(left, up, upLeft) {
  const estimate = left + up - upLeft;
  const leftDistance = Math.abs(estimate - left);
  const upDistance = Math.abs(estimate - up);
  const upLeftDistance = Math.abs(estimate - upLeft);
  if (leftDistance <= upDistance && leftDistance <= upLeftDistance) return left;
  if (upDistance <= upLeftDistance) return up;
  return upLeft;
}

function samplesToRgba(raw, color, width, height, bits) {
  const pixels = width * height;
  const rgba = new Uint8Array(pixels * 4);
  const samples = unpackSamples(raw, width, height, color.components, bits);
  if (!samples) return null;
  if (color.kind === "indexed") {
    for (let i = 0, p = 0; i < pixels; i += 1, p += 4) {
      const index = samples[i] * color.baseComponents;
      if (index + color.baseComponents > color.palette.length) return null;
      if (color.base === "gray") {
        rgba[p] = color.palette[index];
        rgba[p + 1] = color.palette[index];
        rgba[p + 2] = color.palette[index];
      } else if (color.base === "rgb") {
        rgba[p] = color.palette[index];
        rgba[p + 1] = color.palette[index + 1];
        rgba[p + 2] = color.palette[index + 2];
      } else return null;
      rgba[p + 3] = 255;
    }
    return rgba;
  }
  if (color.kind === "rgb") {
    for (let i = 0, p = 0; i < pixels; i += 1, p += 4) {
      const s = i * 3;
      rgba[p] = samples[s];
      rgba[p + 1] = samples[s + 1];
      rgba[p + 2] = samples[s + 2];
      rgba[p + 3] = 255;
    }
    return rgba;
  }
  if (color.kind === "gray") {
    for (let i = 0, p = 0; i < pixels; i += 1, p += 4) {
      rgba[p] = samples[i];
      rgba[p + 1] = samples[i];
      rgba[p + 2] = samples[i];
      rgba[p + 3] = 255;
    }
    return rgba;
  }
  if (color.kind === "cmyk") return cmykToRgba(samples, width, height, 4);
  return null;
}

function unpackIndices(raw, width, height, bits) {
  if (bits === 8) {
    return raw.length >= width * height ? raw.subarray(0, width * height) : null;
  }
  const rowBits = width * bits;
  const rowBytes = Math.ceil(rowBits / 8);
  if (raw.length < rowBytes * height) return null;
  const max = (1 << bits) - 1;
  const output = new Uint8Array(width * height);
  let dest = 0;
  for (let y = 0; y < height; y += 1) {
    let bitOffset = 0;
    const row = raw.subarray(y * rowBytes, y * rowBytes + rowBytes);
    for (let x = 0; x < width; x += 1) {
      const byte = row[bitOffset >> 3];
      const shift = 8 - bits - (bitOffset & 7);
      output[dest] = (byte >> shift) & max;
      dest += 1;
      bitOffset += bits;
    }
  }
  return output;
}

function packIndices(indices, width, height, bits) {
  if (bits === 8) return indices;
  const rowBytes = Math.ceil((width * bits) / 8);
  const output = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y += 1) {
    let bitOffset = 0;
    for (let x = 0; x < width; x += 1) {
      const shift = 8 - bits - (bitOffset & 7);
      output[y * rowBytes + (bitOffset >> 3)] |= (indices[y * width + x] & ((1 << bits) - 1)) << shift;
      bitOffset += bits;
    }
  }
  return output;
}

function unpackSamples(raw, width, height, components, bits) {
  if (bits === 8) {
    const needed = width * height * components;
    return raw.length >= needed ? raw.subarray(0, needed) : null;
  }
  if (bits === 16) {
    const needed = width * height * components * 2;
    if (raw.length < needed) return null;
    const output = new Uint8Array(width * height * components);
    for (let i = 0; i < output.length; i += 1) output[i] = raw[i * 2];
    return output;
  }
  const rowBits = width * components * bits;
  const rowBytes = Math.ceil(rowBits / 8);
  if (raw.length < rowBytes * height) return null;
  const max = (1 << bits) - 1;
  const output = new Uint8Array(width * height * components);
  let dest = 0;
  for (let y = 0; y < height; y += 1) {
    let bitOffset = 0;
    const row = raw.subarray(y * rowBytes, y * rowBytes + rowBytes);
    for (let x = 0; x < width * components; x += 1) {
      const byte = row[bitOffset >> 3];
      const shift = 8 - bits - (bitOffset & 7);
      const value = (byte >> shift) & max;
      output[dest] = Math.round((value * 255) / max);
      dest += 1;
      bitOffset += bits;
    }
  }
  return output;
}

function cmykToRgba(samples, width, height, components) {
  const pixels = width * height;
  if (samples.length < pixels * components) return null;
  const rgba = new Uint8Array(pixels * 4);
  for (let i = 0, p = 0; i < pixels; i += 1, p += 4) {
    const s = i * components;
    const c = samples[s] / 255;
    const m = samples[s + 1] / 255;
    const y = samples[s + 2] / 255;
    const k = components > 3 ? samples[s + 3] / 255 : 0;
    rgba[p] = Math.round(255 * (1 - c) * (1 - k));
    rgba[p + 1] = Math.round(255 * (1 - m) * (1 - k));
    rgba[p + 2] = Math.round(255 * (1 - y) * (1 - k));
    rgba[p + 3] = 255;
  }
  return rgba;
}

function applyDecode(rgba, dict, color) {
  const decode = dict.lookup(PDFName.of("Decode"));
  if (!(decode instanceof PDFArray) || color.kind === "indexed") return;
  const channels = color.kind === "gray" ? 1 : 3;
  if (decode.size() < channels * 2) return;
  for (let channel = 0; channel < channels; channel += 1) {
    const min = decode.lookup(channel * 2).asNumber();
    const max = decode.lookup(channel * 2 + 1).asNumber();
    if (min === 0 && max === 1) continue;
    for (let i = channel; i < rgba.length; i += 4) {
      const value = rgba[i] / 255;
      rgba[i] = Math.round(255 * (min + value * (max - min)));
    }
  }
}

function rescaleMask(document, maskRef, width, height, targetWidth, targetHeight) {
  const mask = document.context.lookup(maskRef);
  if (!(mask instanceof PDFRawStream)) return false;
  if (numberOf(mask.dict, "Width") !== width || numberOf(mask.dict, "Height") !== height) return false;
  if ((numberOf(mask.dict, "BitsPerComponent") ?? 8) !== 8) return false;
  if (colorKind(document, mask.dict)?.kind !== "gray") return false;
  const filters = filterNames(mask.dict);
  if (!filters.length || filters.some((filter) => filter === "DCTDecode" || filter === "JPXDecode" || filter === "CCITTFaxDecode" || filter === "JBIG2Decode")) {
    return false;
  }
  let gray;
  try {
    gray = undoPredictor(decodePDFRawStream(mask).decode(), mask.dict, width, 1);
  } catch {
    return false;
  }
  if (gray.length < width * height) return false;
  const source = gray.length === width * height ? gray : gray.subarray(0, width * height);
  const resized = targetWidth === width && targetHeight === height
    ? source
    : resizeGray(source, width, height, targetWidth, targetHeight);
  const deflated = pako.deflate(resized);
  if (deflated.length >= mask.contents.length && targetWidth === width && targetHeight === height) {
    return true;
  }
  mask.contents = deflated;
  mask.dict.set(PDFName.of("Length"), document.context.obj(deflated.length));
  mask.dict.set(PDFName.of("Filter"), PDFName.of("FlateDecode"));
  mask.dict.set(PDFName.of("Width"), document.context.obj(targetWidth));
  mask.dict.set(PDFName.of("Height"), document.context.obj(targetHeight));
  mask.dict.set(PDFName.of("BitsPerComponent"), document.context.obj(8));
  mask.dict.set(PDFName.of("ColorSpace"), PDFName.of("DeviceGray"));
  mask.dict.delete(PDFName.of("DecodeParms"));
  return true;
}

function targetSize(width, height, placement, level) {
  let nextWidth = width;
  let nextHeight = height;
  if (placement?.width > 0 && placement?.height > 0) {
    nextWidth = Math.min(nextWidth, Math.max(1, Math.round((placement.width / 72) * level.dpi)));
    nextHeight = Math.min(nextHeight, Math.max(1, Math.round((placement.height / 72) * level.dpi)));
  }
  const longest = Math.max(nextWidth, nextHeight);
  if (longest > level.maxPixels) {
    const scale = level.maxPixels / longest;
    nextWidth = Math.max(1, Math.round(nextWidth * scale));
    nextHeight = Math.max(1, Math.round(nextHeight * scale));
  }
  return { width: nextWidth, height: nextHeight };
}

function resizeRgba(source, width, height, targetWidth, targetHeight) {
  const output = new Uint8Array(targetWidth * targetHeight * 4);
  for (let y = 0; y < targetHeight; y += 1) {
    const srcY = ((y + 0.5) * height) / targetHeight - 0.5;
    const y0 = clamp(Math.floor(srcY), 0, height - 1);
    const y1 = clamp(y0 + 1, 0, height - 1);
    const fy = srcY - y0;
    for (let x = 0; x < targetWidth; x += 1) {
      const srcX = ((x + 0.5) * width) / targetWidth - 0.5;
      const x0 = clamp(Math.floor(srcX), 0, width - 1);
      const x1 = clamp(x0 + 1, 0, width - 1);
      const fx = srcX - x0;
      const dest = (y * targetWidth + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        const p00 = source[(y0 * width + x0) * 4 + channel];
        const p10 = source[(y0 * width + x1) * 4 + channel];
        const p01 = source[(y1 * width + x0) * 4 + channel];
        const p11 = source[(y1 * width + x1) * 4 + channel];
        const top = p00 + (p10 - p00) * fx;
        const bottom = p01 + (p11 - p01) * fx;
        output[dest + channel] = Math.round(top + (bottom - top) * fy);
      }
    }
  }
  return output;
}

function resizeGray(source, width, height, targetWidth, targetHeight) {
  const output = new Uint8Array(targetWidth * targetHeight);
  for (let y = 0; y < targetHeight; y += 1) {
    const srcY = ((y + 0.5) * height) / targetHeight - 0.5;
    const y0 = clamp(Math.floor(srcY), 0, height - 1);
    const y1 = clamp(y0 + 1, 0, height - 1);
    const fy = srcY - y0;
    for (let x = 0; x < targetWidth; x += 1) {
      const srcX = ((x + 0.5) * width) / targetWidth - 0.5;
      const x0 = clamp(Math.floor(srcX), 0, width - 1);
      const x1 = clamp(x0 + 1, 0, width - 1);
      const fx = srcX - x0;
      const top = source[y0 * width + x0] + (source[y0 * width + x1] - source[y0 * width + x0]) * fx;
      const bottom = source[y1 * width + x0] + (source[y1 * width + x1] - source[y1 * width + x0]) * fx;
      output[y * targetWidth + x] = Math.round(top + (bottom - top) * fy);
    }
  }
  return output;
}

function collectPlacements(document) {
  const placements = new Map();
  for (let index = 0; index < document.getPageCount(); index += 1) {
    const page = document.getPage(index);
    walkResources(document, page.node, identity(), placements, new Set(), 0);
  }
  return placements;
}

function walkResources(document, node, ctm, placements, seen, depth) {
  if (!node || depth > 6) return;
  const resources = resourcesOf(document, node);
  const xobjects = resources?.lookup(PDFName.of("XObject"));
  const contents = contentSource(node);
  const bytes = contentBytes(document, contents);
  if (!bytes || !xobjects) return;
  const draws = imageDraws(bytes);
  for (const draw of draws) {
    const ref = xobjects.get(PDFName.of(draw.name));
    if (!ref) continue;
    const object = document.context.lookup(ref);
    if (object instanceof PDFRawStream && nameOf(object.dict, "Subtype") === "Image") {
      const drawn = apply(ctm, draw.matrix);
      const width = Math.hypot(drawn[0], drawn[1]);
      const height = Math.hypot(drawn[2], drawn[3]);
      const previous = placements.get(ref.tag);
      if (!previous || width * height > previous.width * previous.height) {
        placements.set(ref.tag, { width, height });
      }
    } else if (object && nameOf(object.dict, "Subtype") === "Form" && ref.tag && !seen.has(ref.tag)) {
      seen.add(ref.tag);
      const matrix = formMatrix(object);
      walkResources(document, object, multiply(ctm, multiply(draw.matrix, matrix)), placements, seen, depth + 1);
    }
  }
}

function contentBytes(document, contents) {
  if (!contents) return null;
  const streams = [];
  if (contents instanceof PDFArray) {
    for (let index = 0; index < contents.size(); index += 1) streams.push(contents.lookup(index));
  } else {
    streams.push(contents);
  }
  const chunks = [];
  for (const stream of streams) {
    if (!(stream instanceof PDFRawStream)) return null;
    try {
      chunks.push(decodePDFRawStream(stream).decode());
    } catch {
      return null;
    }
  }
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.length;
  }
  return joined;
}

function imageDraws(bytes) {
  const tokens = tokenize(bytes);
  const draws = [];
  const stack = [identity()];
  let ctm = identity();
  const numbers = [];
  for (const token of tokens) {
    if (token.type === "number") {
      numbers.push(token.value);
      continue;
    }
    if (token.type !== "operator") {
      numbers.length = 0;
      continue;
    }
    if (token.value === "q") stack.push(ctm.slice());
    else if (token.value === "Q") ctm = stack.pop() || identity();
    else if (token.value === "cm" && numbers.length >= 6) {
      ctm = multiply(ctm, numbers.slice(-6));
    } else if (token.value === "Do" && token.name) {
      draws.push({ name: token.name, matrix: ctm.slice() });
    }
    numbers.length = 0;
  }
  return draws;
}

function tokenize(bytes) {
  const tokens = [];
  let index = 0;
  let lastName = "";
  while (index < bytes.length) {
    const code = bytes[index];
    if (code === 0x25) {
      while (index < bytes.length && bytes[index] !== 0x0a && bytes[index] !== 0x0d) index += 1;
      continue;
    }
    if (isSpace(code)) {
      index += 1;
      continue;
    }
    if (code === 0x28) {
      index = skipLiteral(bytes, index + 1);
      continue;
    }
    if (code === 0x3c && bytes[index + 1] === 0x3c) {
      index += 2;
      continue;
    }
    if (code === 0x3e && bytes[index + 1] === 0x3e) {
      index += 2;
      continue;
    }
    if (code === 0x3c) {
      index += 1;
      while (index < bytes.length && bytes[index] !== 0x3e) index += 1;
      index += 1;
      continue;
    }
    if (code === 0x5b || code === 0x5d || code === 0x7b || code === 0x7d) {
      index += 1;
      continue;
    }
    if (code === 0x2f) {
      index += 1;
      const start = index;
      while (index < bytes.length && !isSpace(bytes[index]) && !isDelimiter(bytes[index])) index += 1;
      lastName = decodeName(bytes.subarray(start, index));
      tokens.push({ type: "name", value: lastName });
      continue;
    }
    if (code === 0x2b || code === 0x2d || code === 0x2e || (code >= 0x30 && code <= 0x39)) {
      const start = index;
      index += 1;
      while (index < bytes.length && ((bytes[index] >= 0x30 && bytes[index] <= 0x39) || bytes[index] === 0x2e)) index += 1;
      tokens.push({ type: "number", value: Number(latin1(bytes.subarray(start, index))) });
      continue;
    }
    const start = index;
    while (index < bytes.length && !isSpace(bytes[index]) && !isDelimiter(bytes[index])) index += 1;
    const operator = latin1(bytes.subarray(start, index));
    tokens.push({ type: "operator", value: operator, name: operator === "Do" ? lastName : "" });
  }
  return tokens;
}

async function snapshot(document, bytes, options) {
  const pages = [];
  for (let index = 0; index < document.getPageCount(); index += 1) {
    const page = document.getPage(index);
    pages.push({
      media: boxOf(page.getMediaBox()),
      crop: boxOf(page.getCropBox()),
      rotation: page.getRotation().angle,
    });
  }
  const texts = await extractTexts(bytes, pages.length, options);
  return { pages, texts };
}

async function extractTexts(bytes, pageCount, options) {
  const pdfjsLib = options.pdfjs || pdfjs;
  const loading = pdfjsLib.getDocument({
    data: bytes.slice(),
    disableWorker: true,
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  });
  const pdf = await loading.promise;
  try {
    if (pdf.numPages !== pageCount) throw new CompressionError("cannotPreservePages");
    const texts = [];
    for (let index = 1; index <= pdf.numPages; index += 1) {
      const page = await pdf.getPage(index);
      const content = await page.getTextContent();
      texts.push(content.items.map((item) => item.str).join(""));
    }
    return texts;
  } finally {
    await pdf.destroy();
  }
}

function sameDocument(before, after) {
  if (before.pages.length !== after.pages.length || before.texts.length !== after.texts.length) return false;
  for (let index = 0; index < before.pages.length; index += 1) {
    const left = before.pages[index];
    const right = after.pages[index];
    if (!sameBox(left.media, right.media) || !sameBox(left.crop, right.crop)) return false;
    if (left.rotation !== right.rotation) return false;
    if (before.texts[index] !== after.texts[index]) return false;
  }
  return true;
}

function sameBox(left, right) {
  return ["x", "y", "width", "height"].every((key) => Math.abs(left[key] - right[key]) < 0.01);
}

function boxOf(box) {
  return { x: box.x, y: box.y, width: box.width, height: box.height };
}

function contentSource(node) {
  if (node instanceof PDFRawStream && nameOf(node.dict, "Subtype") === "Form") return node;
  if (typeof node.Contents === "function") return node.Contents();
  return node.dict?.lookup?.(PDFName.of("Contents")) || null;
}

function resourcesOf(document, node) {
  let current = node;
  for (let depth = 0; current && depth < 8; depth += 1) {
    const resources = current.Resources?.()
      || current.dict?.lookup?.(PDFName.of("Resources"))
      || current.lookup?.(PDFName.of("Resources"));
    if (resources) return resources;
    const parent = current.get?.(PDFName.of("Parent")) || current.dict?.get?.(PDFName.of("Parent"));
    current = parent ? document.context.lookup(parent) : null;
  }
  return null;
}

function formMatrix(stream) {
  const matrix = stream.dict.lookup(PDFName.of("Matrix"));
  if (!(matrix instanceof PDFArray) || matrix.size() < 6) return identity();
  return [0, 1, 2, 3, 4, 5].map((index) => matrix.lookup(index).asNumber());
}

function colorKind(document, dict) {
  const space = dict.lookup(PDFName.of("ColorSpace"));
  if (!space) return null;
  const label = space.toString();
  if (label === "/DeviceRGB" || label === "/CalRGB") return { kind: "rgb", components: 3 };
  if (label === "/DeviceGray" || label === "/CalGray") return { kind: "gray", components: 1 };
  if (label === "/DeviceCMYK") return { kind: "cmyk", components: 4 };
  if (space instanceof PDFArray && space.size() >= 2 && space.lookup(0).toString() === "/ICCBased") {
    const profile = document.context.lookup(space.lookup(1));
    const channels = profile?.dict ? numberOf(profile.dict, "N") : null;
    if (channels === 3) return { kind: "rgb", components: 3, icc: true, space };
    if (channels === 1) return { kind: "gray", components: 1, icc: true, space };
    if (channels === 4) return null;
  }
  if (space instanceof PDFArray && space.size() >= 4 && space.lookup(0).toString() === "/Indexed") {
    const base = colorKind(document, { lookup: () => space.lookup(1) });
    const lookup = space.lookup(3);
    const palette = lookup instanceof PDFRawStream ? decodePDFRawStream(lookup).decode() : lookup?.asBytes?.();
    if (!base || !palette) return null;
    return { kind: "indexed", components: 1, base: base.kind, baseComponents: base.components, palette };
  }
  return null;
}

function filterNames(dict) {
  const filter = dict.lookup(PDFName.of("Filter"));
  if (!filter) return [];
  if (filter instanceof PDFArray) {
    const names = [];
    for (let index = 0; index < filter.size(); index += 1) names.push(filter.lookup(index).decodeText());
    return names;
  }
  return [filter.decodeText()];
}

function nameOf(dict, key) {
  const value = dict.lookup(PDFName.of(key));
  return value?.decodeText?.() || "";
}

function numberOf(dict, key) {
  const value = dict.lookup(PDFName.of(key));
  return value?.asNumber?.();
}

function hasPdfHeader(bytes) {
  const limit = Math.min(bytes.length - 4, 1024);
  for (let index = 0; index <= limit; index += 1) {
    if (PDF_HEADER.every((value, offset) => bytes[index + offset] === value)) return true;
  }
  return false;
}

function hasEncryptDictionary(bytes) {
  const text = latin1(bytes.subarray(Math.max(0, bytes.length - 4096)));
  return /\/Encrypt[\s/<]/.test(text);
}

function isEncryptedError(error) {
  return /encrypted/i.test(String(error?.message || error));
}

function throwIfCancelled(signal) {
  if (signal?.aborted) {
    const error = new Error("cancelled");
    error.name = "AbortError";
    throw error;
  }
}

function asBytes(bytes) {
  if (bytes instanceof Uint8Array) return bytes;
  return new Uint8Array(bytes);
}

function identity() {
  return [1, 0, 0, 1, 0, 0];
}

function multiply(left, right) {
  return [
    left[0] * right[0] + left[2] * right[1],
    left[1] * right[0] + left[3] * right[1],
    left[0] * right[2] + left[2] * right[3],
    left[1] * right[2] + left[3] * right[3],
    left[0] * right[4] + left[2] * right[5] + left[4],
    left[1] * right[4] + left[3] * right[5] + left[5],
  ];
}

function apply(ctm, matrix) {
  return multiply(ctm, matrix);
}

function skipLiteral(bytes, index) {
  let depth = 1;
  while (index < bytes.length && depth > 0) {
    if (bytes[index] === 0x5c) index += 2;
    else {
      if (bytes[index] === 0x28) depth += 1;
      if (bytes[index] === 0x29) depth -= 1;
      index += 1;
    }
  }
  return index;
}

function decodeName(bytes) {
  let name = "";
  for (let index = 0; index < bytes.length; index += 1) {
    if (bytes[index] === 0x23 && index + 2 < bytes.length) {
      name += String.fromCharCode(parseInt(latin1(bytes.subarray(index + 1, index + 3)), 16));
      index += 2;
    } else {
      name += String.fromCharCode(bytes[index]);
    }
  }
  return name;
}

function isSpace(code) {
  return code === 0x00 || code === 0x09 || code === 0x0a || code === 0x0c || code === 0x0d || code === 0x20;
}

function isDelimiter(code) {
  return code === 0x28 || code === 0x29 || code === 0x3c || code === 0x3e || code === 0x5b || code === 0x5d || code === 0x7b || code === 0x7d || code === 0x2f || code === 0x25;
}

function latin1(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
