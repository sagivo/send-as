# Building the extension

The shipped code is bundled (not minified) from `src/` by `build.ts` using Bun's bundler.

```sh
# Requires Bun >= 1.4 (https://bun.sh). Node is not needed to build the extension.
bun install
bun run build        # → dist/chrome/ and dist/firefox/
bun run package      # → also dist/*.zip (needs the `zip` tool; run inside the full repository)
```

- `dist/firefox/` is what is uploaded to addons.mozilla.org; `dist/chrome/` to the Chrome Web Store.
- `manifest.ts` generates both manifests (service worker vs event page, Firefox gecko settings).
- `assets/icon.svg` is rasterised to the 16/32/48/128 px PNGs with `sharp` at build time.
- No code is downloaded or evaluated at runtime; the CSP is `script-src 'self'; object-src 'self'`.
- Tests (from the repository root): `bun test apps/extension`.
