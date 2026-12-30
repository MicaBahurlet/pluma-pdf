import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import jpeg from "jpeg-js";
import { compressBatch, compressPdf, outputName } from "../src/engine.js";
import { encryptedPdf, illustratedPdf, minimalVectorPdf, searchableScanPdf } from "./fixtures.mjs";

test("rejects invalid and empty PDFs without producing output", async () => {
  await assert.rejects(() => compressPdf(new TextEncoder().encode("not a PDF"), "balanced"), { code: "invalidPDF" });
  await assert.rejects(() => compressPdf(new Uint8Array(), "balanced"), { code: "invalidPDF" });
});

test("rejects encrypted PDFs and does not rewrite them", async () => {
  for (const userPassword of [true, false]) {
    const input = encryptedPdf({ userPassword });
    const copy = input.slice();
    await assert.rejects(() => compressPdf(input, "balanced"), { code: "encryptedPDF" });
    assert.deepEqual(input, copy);
  }
});

test("does not keep a rewritten copy when the PDF is already compact", async () => {
  const input = minimalVectorPdf();
  const result = await compressPdf(input, "smallest");
  assert.equal(result.kind, "noReduction");
  assert.equal(result.originalBytes, input.length);
});

test("compresses embedded images, keeps pages, rotation, crop and selectable text", async () => {
  const input = await illustratedPdf();
  const original = await PDFDocument.load(input);
  const sizes = {};
  for (const level of ["highQuality", "balanced", "smallest"]) {
    const result = await compressPdf(input, level);
    assert.equal(result.kind, "saved", level);
    assert.ok(result.compressedBytes < result.originalBytes, level);
    sizes[level] = result.compressedBytes;
    const output = await PDFDocument.load(result.bytes);
    assert.equal(output.getPageCount(), original.getPageCount());
    assert.deepEqual(output.getPage(0).getMediaBox(), original.getPage(0).getMediaBox());
    assert.deepEqual(output.getPage(1).getCropBox(), original.getPage(1).getCropBox());
    assert.equal(output.getPage(1).getRotation().angle, 90);
    assert.equal(output.isEncrypted, false);
  }
  assert.ok(sizes.smallest <= sizes.balanced);
  assert.ok(sizes.balanced <= sizes.highQuality);
});

test("keeps selectable text on a scan-like PDF", async () => {
  const input = await searchableScanPdf();
  const result = await compressPdf(input, "balanced");
  assert.equal(result.kind, "saved");
  assert.ok(result.compressedBytes < input.length);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: result.bytes.slice(), disableWorker: true, isEvalSupported: false, verbosity: 0 }).promise;
  const page = await doc.getPage(1);
  const text = (await page.getTextContent()).items.map((item) => item.str).join("");
  assert.match(text, /Pluma selectable text/);
  await doc.destroy();
});

test("batch continues after errors and cancellation keeps finished results", async () => {
  const good = await illustratedPdf();
  const files = [
    { id: "bad", name: "bad.pdf", bytes: new TextEncoder().encode("nope") },
    { id: "good", name: "good.pdf", bytes: good },
    { id: "later", name: "later.pdf", bytes: good },
  ];
  const controller = new AbortController();
  const report = await compressBatch(files, "smallest", {
    signal: controller.signal,
    usedNames: new Set(),
    onResult(result) {
      if (result.outcome.status === "saved") controller.abort();
    },
  });
  assert.equal(report.cancelledCount, 1);
  assert.equal(report.results.length, 2);
  assert.equal(report.results[0].outcome.code, "invalidPDF");
  assert.equal(report.results[1].outcome.status, "saved");
  assert.equal(report.results[1].outcome.name, "good-pluma.pdf");
});

test("compresses an image drawn through a Form XObject", async () => {
  const jpeg = (await import("jpeg-js")).default;
  const data = Buffer.alloc(640 * 480 * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = i % 251;
    data[i + 1] = (i * 3) % 241;
    data[i + 2] = (i * 7) % 239;
    data[i + 3] = 255;
  }
  const image = jpeg.encode({ data, width: 640, height: 480 }, 92).data;
  const form = "q 200 0 0 140 40 200 cm /Im0 Do Q\n";
  const page = "q /Fm0 Do Q\nBT /F1 18 Tf 48 720 Td (Form text) Tj ET\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 6 0 R >> /XObject << /Fm0 4 0 R >> >> /Contents 5 0 R >>",
    null,
    `<< /Length ${page.length} >>\nstream\n${page}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    null,
  ];
  const parts = objects.map((object, index) => {
    if (index === 3) return Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /XObject << /Im0 7 0 R >> >> /Length ${form.length} >>\nstream\n${form}endstream`), Buffer.alloc(0)]);
    if (index === 6) return Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width 640 /Height 480 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`), image, Buffer.from("\nendstream")]);
    return Buffer.from(object);
  });
  let pdf = Buffer.from("%PDF-1.4\n");
  const offsets = [];
  parts.forEach((part, index) => {
    offsets.push(pdf.length);
    pdf = Buffer.concat([pdf, Buffer.from(`${index + 1} 0 obj\n`), part, Buffer.from("\nendobj\n")]);
  });
  const xref = pdf.length;
  let table = `xref\n0 8\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf = Buffer.concat([pdf, Buffer.from(`${table}trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)]);
  const result = await compressPdf(new Uint8Array(pdf), "balanced");
  assert.equal(result.kind, "saved");
  assert.ok(result.compressedBytes < pdf.length);
});

test("output names avoid collisions", () => {
  const used = new Set(["diseño-pluma.pdf"]);
  assert.equal(outputName("diseño.pdf", used), "diseño-pluma-2.pdf");
});

test("recompresses 16-bit gray and keeps Indexed palettes", async () => {
  const gray16 = rawImagePdf({
    width: 120,
    height: 120,
    bits: 16,
    colorSpace: "/DeviceGray",
    samples: gray16Samples(120, 120),
  });
  const grayResult = await compressPdf(gray16, "balanced");
  assert.equal(grayResult.kind, "saved");
  assert.ok(grayResult.compressedBytes < gray16.length);

  const indexed = indexedPdf();
  const indexedResult = await compressPdf(indexed, "balanced");
  assert.equal(indexedResult.kind, "saved");
  const rewritten = await PDFDocument.load(indexedResult.bytes);
  assert.equal(Buffer.from(indexedResult.bytes).includes(Buffer.from("/Indexed")), true);
  assert.ok(indexedResult.compressedBytes < indexed.length);
  assert.equal(rewritten.getPageCount(), 1);
});

test("leaves CMYK images intact when they do not need downsampling", async () => {
  const input = rawImagePdf({
    width: 80,
    height: 80,
    bits: 8,
    colorSpace: "/DeviceCMYK",
    samples: cmykSamples(80, 80),
  });
  const result = await compressPdf(input, "smallest");
  assert.equal(result.kind, "noReduction");
  assert.equal(result.originalBytes, input.length);
});

test("downsamples oversized CMYK Flate without leaving DeviceCMYK", async () => {
  const input = rawImagePdf({
    width: 360,
    height: 360,
    bits: 8,
    colorSpace: "/DeviceCMYK",
    samples: cmykSamples(360, 360),
    draw: 72,
  });
  const result = await compressPdf(input, "balanced");
  assert.equal(result.kind, "saved");
  const text = Buffer.from(result.bytes).toString("latin1");
  assert.equal(text.includes("/DeviceCMYK"), true);
  assert.equal(text.includes("/DCTDecode"), false);
  const rewritten = await PDFDocument.load(result.bytes);
  assert.equal(rewritten.getPageCount(), 1);
  assert.ok(result.compressedBytes < input.length);
});

test("does not recompress a JPEG that is already within the level resolution", async () => {
  const jpegBytes = noisyJpegBytes();
  const content = "q 320 0 0 240 0 0 cm /Im0 Do Q\nBT /F1 12 Tf 12 260 Td (Same size) Tj ET\n";
  const objects = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 280] /Resources << /Font << /F1 6 0 R >> /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>"),
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width 320 /Height 240 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`),
      jpegBytes,
      Buffer.from("\nendstream"),
    ]),
    Buffer.from(`<< /Length ${content.length} >>\nstream\n${content}endstream`),
    Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),
  ];
  const input = assemblePdf(objects);
  const result = await compressPdf(input, "balanced");
  assert.equal(result.kind, "noReduction");
});

test("keeps links and outlines that the source already contains", async () => {
  const input = linkedOutlinedPdf();
  const result = await compressPdf(input, "balanced");
  const bytes = result.kind === "saved" ? result.bytes : input;
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: bytes.slice(), disableWorker: true, isEvalSupported: false, verbosity: 0 }).promise;
  const outline = await doc.getOutline();
  assert.equal(outline?.[0]?.title, "Inicio");
  const annots = await (await doc.getPage(1)).getAnnotations();
  assert.equal(annots.some((annot) => annot.url === "https://micaela-bahurlet.vercel.app/"), true);
  await doc.destroy();
});

function rawImagePdf({ width, height, bits, colorSpace, samples, draw = width }) {
  const content = `q ${draw} 0 0 ${draw} 0 0 cm /Im0 Do Q\nBT /F1 12 Tf 8 8 Td (Keep text) Tj ET\n`;
  const box = Math.max(200, draw + 20);
  const objects = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${box} ${box}] /Resources << /Font << /F1 6 0 R >> /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`),
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace ${colorSpace} /BitsPerComponent ${bits} /Length ${samples.length} >>\nstream\n`),
      Buffer.from(samples),
      Buffer.from("\nendstream"),
    ]),
    Buffer.from(`<< /Length ${content.length} >>\nstream\n${content}endstream`),
    Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),
  ];
  return assemblePdf(objects);
}

function indexedPdf() {
  const width = 96;
  const height = 96;
  const palette = Buffer.alloc(256 * 3);
  for (let index = 0; index < 256; index += 1) {
    palette[index * 3] = index;
    palette[index * 3 + 1] = 255 - index;
    palette[index * 3 + 2] = (index * 3) & 255;
  }
  const samples = Buffer.alloc(width * height);
  for (let i = 0; i < samples.length; i += 1) samples[i] = (i * 7) & 255;
  const hex = palette.toString("hex");
  const content = `q 96 0 0 96 20 40 cm /Im0 Do Q\nBT /F1 12 Tf 12 180 Td (Indexed) Tj ET\n`;
  const objects = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 6 0 R >> /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>"),
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace [/Indexed /DeviceRGB 255 <${hex}>] /BitsPerComponent 8 /Length ${samples.length} >>\nstream\n`),
      samples,
      Buffer.from("\nendstream"),
    ]),
    Buffer.from(`<< /Length ${content.length} >>\nstream\n${content}endstream`),
    Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),
  ];
  return assemblePdf(objects);
}

function linkedOutlinedPdf() {
  const jpeg = noisyJpegBytes();
  const content = "q 160 0 0 120 20 40 cm /Im0 Do Q\nBT /F1 12 Tf 20 180 Td (Links) Tj ET\n";
  const objects = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R /Outlines 7 0 R >>"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 220] /Resources << /Font << /F1 6 0 R >> /XObject << /Im0 4 0 R >> >> /Contents 5 0 R /Annots [9 0 R] >>"),
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width 320 /Height 240 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),
      jpeg,
      Buffer.from("\nendstream"),
    ]),
    Buffer.from(`<< /Length ${content.length} >>\nstream\n${content}endstream`),
    Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),
    Buffer.from("<< /Type /Outlines /First 8 0 R /Last 8 0 R /Count 1 >>"),
    Buffer.from("<< /Title (Inicio) /Parent 7 0 R /Dest [3 0 R /XYZ 0 220 0] >>"),
    Buffer.from("<< /Type /Annot /Subtype /Link /Rect [20 170 160 190] /Border [0 0 0] /A << /S /URI /URI (https://micaela-bahurlet.vercel.app/) >> >>"),
  ];
  return assemblePdf(objects);
}

function assemblePdf(objects) {
  let pdf = Buffer.from("%PDF-1.4\n");
  const offsets = [];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf = Buffer.concat([pdf, Buffer.from(`${index + 1} 0 obj\n`), object, Buffer.from("\nendobj\n")]);
  });
  const xref = pdf.length;
  const table = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  return new Uint8Array(Buffer.concat([pdf, Buffer.from(`${table}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)]));
}

function gray16Samples(width, height) {
  const samples = Buffer.alloc(width * height * 2);
  for (let i = 0; i < width * height; i += 1) {
    const value = (i * 37) & 65535;
    samples[i * 2] = value >> 8;
    samples[i * 2 + 1] = value & 255;
  }
  return samples;
}

function cmykSamples(width, height) {
  const samples = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    samples[i * 4] = i & 255;
    samples[i * 4 + 1] = (i * 3) & 255;
    samples[i * 4 + 2] = (i * 5) & 255;
    samples[i * 4 + 3] = 12;
  }
  return samples;
}

function noisyJpegBytes() {
  const data = Buffer.alloc(320 * 240 * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = i % 251;
    data[i + 1] = (i * 3) % 241;
    data[i + 2] = (i * 7) % 239;
    data[i + 3] = 255;
  }
  return jpeg.encode({ data, width: 320, height: 240 }, 92).data;
}
