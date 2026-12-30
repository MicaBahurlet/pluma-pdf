# Pluma

[Español](README.md)

Pluma is a native PDF compressor for macOS. It processes files on your Mac without an internet connection or uploading documents. The interface follows the app's selected language (English or Spanish) and the system appearance.

Made by [Micaela Bahurlet](https://micaela-bahurlet.vercel.app/).

## Install from source

Pluma 0.1.1 requires macOS 14 or newer on Apple Silicon, running natively (without Rosetta), and Swift 6.0 or newer. If you need the Command Line Tools, install them with `xcode-select --install` and check the active toolchain with `swift --version`. You don't need the full Xcode app.

Download and extract the source archive for tag `v0.1.1`, or check out that tag in your clone. Run this from the source directory:

```sh
bash scripts/install-local.sh
```

Once it finishes, open `Pluma.app` from `~/Applications` (your user Applications folder). The installer builds the app, ad hoc signs it locally, and verifies the signature before installing. It does not launch the app, use `sudo`, mount a DMG, or change Gatekeeper or quarantine. The app is not Developer ID signed or notarized.

To use a different destination, run `bash scripts/install-local.sh --destination "/path/to/another folder"`. Relative paths are resolved from where you run the script. The folder is created if it doesn't exist. `/Applications` and its subfolders are not allowed, including through symlinks. If `Pluma.app` already exists at the destination, even as a broken symlink, the installer refuses to replace it. To upgrade, manually move the previous app or symlink out of that path and run the installer again.

## Use Pluma

1. Pick High Quality, Balanced, or Smallest.
2. Drag PDFs onto the window or use the file picker.
3. Check how much space each result saved and use the Finder button to locate it.

Pluma only saves smaller copies. It puts them next to the originals with a `-pluma.pdf` suffix, or `-pluma-2.pdf` and so on if needed. Originals are never modified. Cancelling keeps completed copies; an in-progress Quartz write has to finish before its copy can be discarded.

Compression targets embedded images; Pluma does not rasterize entire pages or run OCR. It checks page count, geometry, and selectable text before saving. Mostly vector or already optimized PDFs may not get smaller. Encrypted PDFs are rejected, and rewriting the copy does not preserve digital signatures.

## Develop and test

```sh
swift build
swift run Pluma
swift test --disable-xctest
bash scripts/test-install-local.sh
```

The installer test uses temporary destinations, including a temporary `HOME`, to check the built bundle, signature, and no-overwrite behavior.

`./scripts/build-dmg.sh` still builds `dist/Pluma-0.1.1-arm64.dmg` for local use. It accepts `VERSION` (`X.Y.Z`), `BUILD_NUMBER`, `ICON_PATH`, and `OUTPUT_DIR` environment overrides, with relative paths resolved from the repository root.

## Releases

GitHub Actions runs Swift and installer tests for pull requests (including forks) with read-only permissions and no additional secrets. The tests also run for `vX.Y.Z` tags.

Starting with 0.1.1, releases in this repository are source-only. `main` is locked: pull requests are open for review and cannot be merged. Each `vX.Y.Z` tag points to the tested commit on its release branch. GitHub generates the source archives; the release does not attach a DMG.

## License

[MIT](LICENSE) © 2026 Micaela Bahurlet.
