import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, stat, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { encryptedPdf, illustratedPdf } from "./fixtures.mjs";

const dist = join(fileURLToPath(new URL(".", import.meta.url)), "..", "dist");
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};

function serve() {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    let relative = decodeURIComponent(url.pathname);
    if (relative === "/pluma-pdf") {
      response.writeHead(302, { location: "/pluma-pdf/" }).end();
      return;
    }
    if (relative.startsWith("/pluma-pdf/")) relative = relative.slice("/pluma-pdf".length);
    if (relative.endsWith("/")) relative += "index.html";
    const file = normalize(join(dist, relative));
    if (!file.startsWith(dist)) {
      response.writeHead(403).end();
      return;
    }
    try {
      const info = await stat(file);
      if (!info.isFile()) throw new Error("missing");
      response.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" });
      response.end(await readFile(file));
    } catch {
      response.writeHead(404).end("Not found");
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

test("browser compresses locally, keeps the UI bilingual and works offline", async () => {
  const folder = await mkdtemp(join(tmpdir(), "pluma-web-"));
  const sample = join(folder, "informe.pdf");
  const secret = join(folder, "privado.pdf");
  await writeFile(sample, await illustratedPdf());
  await writeFile(secret, encryptedPdf({ userPassword: true }));

  const server = await serve();
  const { port } = server.address();
  const browser = await chromium.launch();
  const context = await browser.newContext({ acceptDownloads: true, locale: "es-AR" });
  const page = await context.newPage();
  const external = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== `http://127.0.0.1:${port}`) external.push(request.url());
  });

  try {
    await page.goto(`http://127.0.0.1:${port}/pluma-pdf/`);
    await page.getByRole("heading", { name: "Aligerá tus PDF" }).waitFor();
    await page.locator("#file-input").setInputFiles([sample, secret]);
    await page.getByRole("button", { name: "Descargar resultado" }).waitFor({ timeout: 45000 });
    await page.getByText("Este PDF está cifrado o protegido por contraseña.").waitFor();
    assert.equal(external.length, 0, external.join("\n"));

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Descargar resultado" }).click();
    const download = await downloadPromise;
    assert.equal(download.suggestedFilename(), "informe-pluma.pdf");
    const saved = join(folder, "informe-pluma.pdf");
    await download.saveAs(saved);
    const bytes = await readFile(saved);
    assert.ok(bytes.length < (await readFile(sample)).length);
    assert.equal(bytes.subarray(0, 4).toString(), "%PDF");
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const compressed = await pdfjs.getDocument({ data: new Uint8Array(bytes), disableWorker: true, isEvalSupported: false, verbosity: 0 }).promise;
    assert.equal(compressed.numPages, 2);
    const text = (await (await compressed.getPage(1)).getTextContent()).items.map((item) => item.str).join("");
    assert.match(text, /Pluma selectable text/);
    await compressed.destroy();

    await page.locator("#file-input").setInputFiles([sample, sample, sample, sample]);
    await page.getByRole("button", { name: "Cancelar" }).click();
    await page.locator("#summary").getByText(/Lote cancelado/).waitFor({ timeout: 15000 });

    await page.getByRole("button", { name: "English" }).click();
    await page.getByRole("heading", { name: "Batch results" }).waitFor();
    await page.getByRole("button", { name: "Install app" }).click();
    await page.getByRole("heading", { name: "Install Pluma" }).waitFor();
    await page.locator("#install-path").waitFor();
    assert.match(await page.locator("#install-path").textContent(), /Chrome or Edge|Add to Dock/);
    await page.locator("#install-visual").waitFor();
    await page.getByRole("button", { name: "Close" }).click();

    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    await page.reload();
    await page.getByRole("heading", { name: "Make your PDFs lighter" }).waitFor();
    assert.equal(external.length, 0, external.join("\n"));
  } finally {
    await browser.close();
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});
