import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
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

await writeNotices();

async function writeNotices() {
  const notices = ["Pluma web\n", await readFile(join(root, "LICENSE"), "utf8"), "\nThird-party notices\n"];
  const allowed = new Set(["MIT", "BSD-3-Clause", "Apache-2.0", "0BSD", "(MIT AND Zlib)", "MIT AND Zlib"]);
  for (const name of ["buffer", "jpeg-js", "pako", "pdf-lib", "pdfjs-dist", "@pdf-lib/standard-fonts", "@pdf-lib/upng", "base64-js", "ieee754", "tslib"]) {
    const dir = join(root, "node_modules", name);
    const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
    const license = String(pkg.license || "");
    if (!allowed.has(license) || /AGPL|GPL-3|GPL-2/i.test(license)) {
      throw new Error(`Licencia incompatible o desconocida en ${name}: ${license}`);
    }
    const file = await findLicense(dir);
    notices.push(`\n## ${name} ${pkg.version} (${license})\n`);
    notices.push(file ? await readFile(file, "utf8") : `${license}\n`);
  }
  await writeFile(join(dist, "LICENSE.txt"), notices.join(""));
  await writeFile(join(dist, "THIRD_PARTY.txt"), notices.join(""));
}

async function findLicense(dir) {
  const names = await readdir(dir);
  const match = names.find((name) => /^licen[cs]e/i.test(name) || name === "LICENSE.md");
  return match ? join(dir, match) : null;
}
