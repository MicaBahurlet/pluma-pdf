import assert from "node:assert/strict";
import test from "node:test";
import { zipStore } from "../src/zip.js";

test("grouped download is a zip with the compressed copies", () => {
  const zip = zipStore([
    { name: "uno-pluma.pdf", bytes: new TextEncoder().encode("%PDF-one") },
    { name: "dos-pluma.pdf", bytes: new TextEncoder().encode("%PDF-two") },
  ]);
  const text = new TextDecoder().decode(zip);
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
  assert.match(text, /uno-pluma\.pdf/);
  assert.match(text, /dos-pluma\.pdf/);
  assert.match(text, /%PDF-one/);
});
