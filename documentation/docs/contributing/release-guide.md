# Release Guide

This guide covers building, signing, and publishing MRCode releases across all supported platforms.

## Prerequisites

### Common

- **Rust** 1.77+ (`rustup` recommended)
- **Node.js** 20+ (LTS recommended)
- **npm** 10+

### macOS

- Xcode Command Line Tools (`xcode-select --install`)
- Apple Developer Program membership (for signing and notarization)
- Valid Developer ID Application certificate in Keychain

### Windows

- Visual Studio Build Tools 2022 (with C++ workload)
- WebView2 (bootstrapped automatically via Tauri config)
- Windows SDK 10.0.19041+

### Linux

- `libwebkit2gtk-4.1-dev`
- `build-essential`
- `libssl-dev`
- `libgtk-3-dev`
- `libayatana-appindicator3-dev`
- `librsvg2-dev`

## Building for Production

Run the full production build:

```bash
npm run tauri:build
```

This executes `next build` for the frontend and `cargo build --release` for the Rust backend, then bundles the application.

Output artifacts are placed in `src-tauri/target/release/bundle/`.

## Platform-Specific Notes

### macOS

#### Code Signing

1. Ensure your Developer ID Application certificate is installed in Keychain Access.
2. Set environment variables for signing:

```bash
export APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (TEAM_ID)"
```

3. Build with signing:

```bash
APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (TEAM_ID)" npm run tauri:build
```

#### Notarization

After signing, notarize the app with Apple:

```bash
export APPLE_ID="your-apple-id@email.com"
export APPLE_PASSWORD="app-specific-password"
export APPLE_TEAM_ID="YOUR_TEAM_ID"
```

Tauri handles notarization automatically when these environment variables are set during the build.

The output will be a `.dmg` and `.app.bundle` in `src-tauri/target/release/bundle/macos/`.

### Windows

#### WebView2

MRCode configures `webviewInstallMode` as `downloadBootstrapper` in `tauri.conf.json`. This means WebView2 will be automatically downloaded and installed if not present on the user's system.

#### MSIX Packaging

The current bundle targets include `msi`. To build an MSIX package:

```bash
npm run tauri:build
```

Output: `src-tauri/target/release/bundle/msi/`

For Windows Store submission, convert to MSIX format and validate with the Windows App Certification Kit (WACK).

### Linux

#### deb Package

The `deb` target is included in the bundle configuration. Output:

```
src-tauri/target/release/bundle/deb/
```

Install with:

```bash
sudo dpkg -i mrcode_1.0.0_amd64.deb
```

#### AppImage

To build an AppImage, add `"appimage"` to the `bundle.targets` array in `tauri.conf.json`:

```json
"targets": ["app", "deb", "appimage"]
```

Output: `src-tauri/target/release/bundle/appimage/`

AppImages are portable and require no installation:

```bash
chmod +x MRCode_1.0.0_amd64.AppImage
./MRCode_1.0.0_amd64.AppImage
```

## Auto-Updates Configuration

Tauri's updater is configured in `tauri.conf.json` under the `plugins.updater` key. To enable auto-updates:

1. Add the updater configuration to `tauri.conf.json`:

```json
{
  "plugins": {
    "updater": {
      "endpoints": ["https://releases.mrcode.dev/update/{{target}}/{{arch}}/{{current_version}}"],
      "pubkey": "YOUR_PUBLIC_KEY_HERE"
    }
  }
}
```

2. Generate a keypair for signing updates:

```bash
npm run tauri signer generate -w ~/.tauri/mrcode.key
```

3. Set the signing key environment variables when building:

```bash
export TAURI_SIGNING_PRIVATE_KEY="your-private-key"
export TAURI_SIGNING_PUBLIC_KEY="your-public-key"
```

4. Host the update manifest JSON at the configured endpoint. The manifest must include:

- `version`: the new version string
- `notes`: release notes
- `pub_date`: ISO 8601 date
- `platforms`: map of platform targets to download URLs and signatures

## Version Bumping Workflow

Versions are bumped automatically from conventional commits by `scripts/semantic-release.mjs` (no GitHub Actions required).

### Automatic (git hook)

The root `prepare` script (`npm install` / `npm ci`) installs the hook automatically via `scripts/install-hooks.mjs`. To enable or repair it manually in an existing clone:

```bash
npm run hooks:install
git config core.hooksPath
# should print: .githooks
```

Then commit normally with a conventional message:

```bash
git commit -m "feat(mrc-agent): add quick guide popover"
```

The `.githooks/post-commit` hook runs the release script after a commit and creates a follow-up `chore(release): <package>@<version>` commit with the version bumps, changelog updates, and local tags:

- `feat` → minor, `fix`/`perf`/`refactor`/`revert` → patch, `!`/`BREAKING CHANGE:` → major, `docs`/`chore`/`build`/`test`/`ci` → no release.
- `mrcode` updates `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `Cargo.toml` (workspace), `src-tauri/Cargo.toml`, path dependency pins, and `Cargo.lock`.
- Each extension in `extensions/*`, including nested extension manifests such as `extensions/board/extensions/mrc-board/package.json`, updates its `package.json` and `package-lock.json` and writes its `CHANGELOG.md`.
- `extension-host`, `monaco-wasm`, `packages/npm`, and `packages/pypi` are handled the same way.
- A commit scope such as `mrc-agent` restricts the bump to that package; otherwise changed paths decide.
- The release commit only includes the managed version/changelog files; unrelated staged changes are untouched.

### Manual preview/apply

```bash
npm run release:semantic:dry
node scripts/semantic-release.mjs --since v0.3.0 --dry-run
node scripts/semantic-release.mjs --changes --bump minor --packages mrc-agent \
  --message "feat(mrc-agent): describe the change"
node scripts/semantic-release.mjs --since v0.3.0 --commit --tag
```

Tags are local (`v<version>` for the app, `<package>-v<version>` for independent packages). Pushing tags and publishing artifacts remain separate manual steps.

## Release Checklist

- [ ] All CI checks pass on `main`
- [ ] Version bumped automatically by the semantic release hook/script (or verified in `package.json`, `tauri.conf.json`, `Cargo.toml`)
- [ ] `CHANGELOG.md` updated with release date and changes
- [ ] `npm run check` passes (React type check)
- [ ] `npx tsc --noEmit` passes (frontend TypeScript)
- [ ] `cd src-tauri && cargo check` passes (Rust)
- [ ] `cd extension-host && npx tsc --noEmit` passes (extension host)
- [ ] `npx next build` succeeds (production build)
- [ ] `npx vitest run` passes (unit tests)
- [ ] Platform builds tested locally (macOS / Windows / Linux)
- [ ] Code signing applied (macOS / Windows)
- [ ] Notarization completed (macOS)
- [ ] Git tag created (`vX.Y.Z`)
- [ ] Release artifacts uploaded to GitHub Releases
- [ ] Update manifest published (if auto-updates enabled)
- [ ] Release notes drafted on GitHub
