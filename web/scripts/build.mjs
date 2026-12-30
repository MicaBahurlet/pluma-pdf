import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await cp(join(root, "public"), dist, { recursive: true });
await cp(join(root, "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"), join(dist, "pdf.worker.mjs"));

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ["src/app.js", "src/compress-worker.js"],
  outdir: dist,
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["es2022"],
  sourcemap: false,
  legalComments: "eof",
  logLevel: "info",
});
