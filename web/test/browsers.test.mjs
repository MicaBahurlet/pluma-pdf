import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, stat, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit, devices } from "playwright";
import { illustratedPdf } from "./fixtures.mjs";

const dist = join(fileURLToPath(new URL(".", import.meta.url)), "..", "dist");
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

function serve() {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    let relative = decodeURIComponent(url.pathname);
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
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

const targets = [
  { name: "webkit", launch: () => webkit.launch(), context: { locale: "es-AR", acceptDownloads: true }, install: /Safari en macOS|Chrome o Edge/ },
  { name: "firefox", launch: () => firefox.launch({ timeout: process.env.CI ? 30000 : 8000 }), context: { locale: "es-AR", acceptDownloads: true }, install: /Chrome o Edge en escritorio/ },
  { name: "iphone", launch: () => webkit.launch(), context: { ...devices["iPhone 13"], locale: "es-AR", acceptDownloads: true }, install: /iPhone o iPad/ },
  { name: "android", launch: () => chromium.launch(), context: { ...devices["Pixel 5"], locale: "es-AR", acceptDownloads: true }, install: /Chrome en Android/ },
];

for (const target of targets) {
  test(`${target.name}: compress, batch, cancel, download, offline and layout`, async () => {
    const folder = await mkdtemp(join(tmpdir(), "pluma-browser-"));
    const first = join(folder, "uno.pdf");
    const second = join(folder, "dos.pdf");
    const sample = await illustratedPdf();
    await writeFile(first, sample);
    await writeFile(second, sample);
    const server = await serve();
    const { port } = server.address();
    let browser;
    try {
      browser = await target.launch();
    } catch (error) {
      server.closeAllConnections?.();
      if (server.listening) {
        await new Promise((resolve) => server.close(resolve));
      }
      if (target.name === "firefox" && !process.env.CI) {
        test.skip(`Firefox no pudo iniciarse en este entorno: ${error.message.split("\n")[0]}`);
        return;
      }
      throw error;
    }
    const context = await browser.newContext(target.context);
    const page = await context.newPage();
    try {
      await page.goto(`http://127.0.0.1:${port}/pluma-pdf/`);
      await page.getByRole("heading", { name: "Aligerá tus PDF" }).waitFor();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 1, `${target.name} overflow ${overflow}`);
      const manifest = await page.evaluate(async () => {
        const response = await fetch("./manifest.webmanifest");
        return response.json();
      });
      assert.equal(manifest.id, "/pluma-pdf/");
      assert.equal(manifest.scope, "/pluma-pdf/");
      assert.equal(manifest.start_url, "/pluma-pdf/");

      await page.locator("#file-input").setInputFiles([first, second]);
      await page.getByRole("button", { name: "Descargar resultado" }).first().waitFor({ timeout: 60000 });
      await page.getByRole("button", { name: "Descargar todos" }).waitFor();

      const one = page.waitForEvent("download");
      await page.getByRole("button", { name: "Descargar resultado" }).first().click();
      assert.equal((await one).suggestedFilename(), "uno-pluma.pdf");

      const zip = page.waitForEvent("download");
      await page.getByRole("button", { name: "Descargar todos" }).click();
      assert.equal((await zip).suggestedFilename(), "pluma-lote.zip");

      await page.locator("#file-input").setInputFiles([first, second, first, second]);
      await page.getByRole("button", { name: "Cancelar" }).click();
      await page.locator("#summary").getByText(/Lote cancelado/).waitFor({ timeout: 20000 });

      await page.getByRole("button", { name: "Instalar app" }).click();
      const pathText = await page.locator("#install-path").textContent();
      assert.match(pathText, target.install);
      await page.getByRole("button", { name: "Cerrar" }).click();

      await page.evaluate(() => navigator.serviceWorker.ready);
      await new Promise((resolve) => server.close(resolve));
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "Aligerá tus PDF" }).waitFor();
    } finally {
      await browser.close();
      if (server.listening) {
        server.closeAllConnections?.();
        await new Promise((resolve) => server.close(resolve));
      }
    }
  });
}
