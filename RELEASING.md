# Releasing

These steps are for project maintainers. Contributors should submit changes through pull requests and do not need to publish releases.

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

The GitHub Actions release workflow validates that the tag matches `src-tauri/tauri.conf.json`, runs checks, builds the desktop packages, and creates a GitHub Release with generated notes and installers. Desktop releases do not require `VITE_GOOGLE_CLIENT_ID`; that variable is only needed for the web version's Google Drive integration.
