import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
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

test("output names avoid collisions", () => {
  const used = new Set(["diseño-pluma.pdf"]);
  assert.equal(outputName("diseño.pdf", used), "diseño-pluma-2.pdf");
});
