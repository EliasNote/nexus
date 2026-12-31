# Releasing

These steps are for project maintainers. Contributors should submit changes through pull requests and do not need to publish releases.

## One-time setup: Auto-updater signing keys

Tauri requires cryptographic signatures so desktop installations only accept authentic updates from GitHub Releases.

1. Generate the signing keypair locally (saved outside the repository at `~/.tauri/nexus.key`) and write the public key into `src-tauri/tauri.conf.json`:

   ```bash
   npm run tauri:keygen
   ```

2. In GitHub (**Settings → Secrets and variables → Actions**), create:
   - `TAURI_SIGNING_PRIVATE_KEY`: full text content of `~/.tauri/nexus.key`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: the password chosen during generation (omit or leave empty if generated without a password)

3. Commit the updated `plugins.updater.pubkey` field in `src-tauri/tauri.conf.json` to `main`.

## Prepare a release

Choose the release version, then update the Tauri and Cargo versions together:

```bash
npm run tauri:version -- 0.1.1
```

Commit the version changes on a branch and merge them into `main` through a pull request.

## Publish

Create and push a matching version tag on the merged commit in `main`:

```bash
git tag v0.1.1
git push origin v0.1.1
```

The GitHub Actions release workflow validates that the tag matches `src-tauri/tauri.conf.json`, runs checks, builds signed desktop packages for Windows (`.msi`, `.exe`), Ubuntu (`.deb`), and Fedora (`.rpm`), creates a GitHub Release with generated notes and installers, and publishes `latest.json` for in-app auto-updates. Desktop releases do not require `VITE_GOOGLE_CLIENT_ID`; that variable is only needed for the web version's Google Drive integration.
