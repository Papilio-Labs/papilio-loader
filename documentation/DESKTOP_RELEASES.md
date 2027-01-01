# Desktop Releases (Windows, Linux, macOS)

The Papilio Loader desktop app is built by
[`.github/workflows/release.yml`](../.github/workflows/release.yml) on a native
GitHub Actions runner for each target. This follows
`plans/2026-10-04-papilio-loader-cross-platform-distribution.md` in
papilio-works.

| Platform | Runner | File |
|---|---|---|
| Windows x64 | `windows-latest` | `Papilio.Loader.Setup.<version>.exe` on the release (NSIS, unsigned) |
| Linux x64 | `ubuntu-22.04` | `Papilio-Loader-<version>-linux-<arch>.AppImage` and `.deb` |
| macOS Apple Silicon | `macos-15` | `Papilio-Loader-<version>-mac-arm64.dmg` |
| macOS Intel | `macos-15-intel` | `Papilio-Loader-<version>-mac-x64.dmg` |

Until Apple signing is set up, macOS files end in `-unsigned.dmg` and are test
builds only.

## When the workflow runs

- **Pull request** touching the desktop app, web bundle, packages or lockfile:
  builds and tests every target and uploads the installers as CI artifacts
  (Actions run page, 14 days). Nothing is released.
- **Run workflow** (manual): same, for a release candidate from any branch.
- **Push a `v*` tag**: builds everything, then creates a **draft** GitHub
  release with all installers and `SHA256SUMS-<version>.txt`. Publishing the
  draft is a manual step.

The web loader deploy (`deploy-web.yml`) is separate and unchanged.

## Cutting a release

1. Set the version everywhere with `node scripts/set-version.mjs 0.5.7`
   (root and app `package.json` files, `package-lock.json`, the MCP server
   version and the pages' bundle `?v=`), then `npm run build` and `npm test`.
   The root `package.json` is the one source: the web build reads it for the
   footer, and `apps/desktop/test/version-sync.test.ts` fails if any copy
   drifts. CI also fails if root and desktop differ.
2. Merge to `main`, then tag: `git tag v0.5.5 && git push origin v0.5.5`.
   The tag must equal the desktop version.
3. Wait for the draft release. Every target must build; a failed target fails
   the run rather than producing a partial release.
4. Install each file on a real machine (see the checks below), write release
   notes, then publish the draft.

## Signing

### macOS (needs Apple Developer Program, 99 USD/year)

Add these repository secrets. They are never read on pull-request runs.

| Secret | What it is |
|---|---|
| `MAC_CSC_LINK` | Developer ID Application certificate + key, exported as `.p12`, base64-encoded |
| `MAC_CSC_KEY_PASSWORD` | Password for that `.p12` |
| `APPLE_API_KEY_ID` | App Store Connect API key ID (for notarization) |
| `APPLE_API_ISSUER` | App Store Connect issuer ID |
| `APPLE_API_KEY_P8` | Contents of the `AuthKey_<id>.p8` file |

With all five secrets present on a tag or manual run, the build signs with the
hardened runtime (`apps/desktop/build/entitlements.mac.plist`), notarizes,
staples, and then checks the result with `codesign`, `spctl` and
`stapler validate`. Without all of them, the app gets an ad-hoc signature (so it still
launches on Apple Silicon) and the file name says `-unsigned`.

Unsigned builds turn the hardened runtime off (`-c.mac.hardenedRuntime=false`).
An ad-hoc signature has no Team ID, so with the runtime on, library validation
rejects Electron Framework and the app quits as soon as it opens (seen in 0.5.7
on an Intel MacBook Pro, macOS 12.4). For unsigned macOS builds CI checks that
`codesign -dvv` no longer shows the `runtime` flag, then starts the packaged app
and fails if it exits within 10 seconds. Signed and notarized builds keep the
hardened runtime.

### Windows

Unsigned, as before. SmartScreen shows "Windows protected your PC" on first
run; choose **More info → Run anyway**.

### Linux

No package signing. Check downloads against `SHA256SUMS-<version>.txt`.

## Installing (for the download page and docs)

**Windows:** run `Papilio.Loader.Setup.<version>.exe`.

**Linux, AppImage:** `chmod +x Papilio-Loader-*.AppImage` and run it. Some
distributions need FUSE 2 (`libfuse2` on Ubuntu 22.04+).

**Linux, Debian/Ubuntu:** `sudo apt install ./Papilio-Loader-<version>-linux-<arch>.deb`.

**Linux serial permission:** add yourself to the serial group once, then log
out and back in: `sudo usermod -aG dialout $USER`. Don't run the Loader as
root, and don't add `--no-sandbox`.

**macOS:** open the DMG and drag Papilio Loader to Applications. For an
`-unsigned` test build, the first launch is blocked: open
**System Settings → Privacy & Security** and choose **Open Anyway**.

## Real-hardware checks before publishing

CI only proves the files build. Before publishing a target, check on a real
machine: clean install, USB port selection, FPGA and ESP32 programming over
USB and OTA, saved files, WiFi logs on UDP 7777 (firewall prompt on macOS),
tray/menu behavior, the local MCP server, and upgrading over the previous
version without losing saved files.

## Known gaps

- The app icon is made from a 512 px logo, so the 1024 px Mac size is scaled
  up. Replace `apps/desktop/icon-source/papilio-logo.png` with a larger one and
  run `python3 apps/desktop/scripts/make-icons.py` to sharpen it.
- No auto-update, Homebrew, WinGet, Flatpak or ARM Linux/Windows builds yet.
