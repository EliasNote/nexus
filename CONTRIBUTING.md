# Contributing

Thank you for considering contributing to Nexus! Issues and pull requests are welcome for bug fixes, documentation improvements, and feature proposals.

## Before you start

- Issues are optional: small fixes can be submitted directly as pull requests.
- For new features or major changes to the application's behavior, we recommend opening an issue first to discuss the proposal.
- Do not share passwords, tokens, `.env` files, or real vault data in issues, pull requests, logs, or tests.
- If you find a potential vulnerability, do not post exploitable details in a public issue. Use GitHub's private vulnerability reporting option if it is enabled for this repository; otherwise, contact the maintainer privately.

## Set up your environment

You need Node.js 22 and npm. To develop or build the desktop version, also install the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
git clone https://github.com/EliasNote/nexus.git
cd nexus
npm ci
```

To use Google Drive integration during development, set `VITE_GOOGLE_CLIENT_ID` in a local `.env` file. Do not commit this file.

GitHub desktop releases do not require `VITE_GOOGLE_CLIENT_ID`. Configure it only when building the web version with Google Drive integration.

Before creating a release, update the Tauri and Cargo versions together:

```bash
npm run tauri:version -- 0.1.1
```

Commit and merge the version change to `main`, then create and push the matching tag (for example, `v0.1.1`). The release workflow checks that the tag matches `src-tauri/tauri.conf.json`.

## Validate your changes

Run the tests, build, and linter before opening a pull request:

```bash
npm test
npm run build
npm run lint
```

For changes that affect the desktop application, also validate the Tauri build in an environment with the required prerequisites installed:

```bash
npm run tauri:build
```

Add or update tests when changing behavior. Update the in-app manual if a change affects how users use the application or the information shown to them.

## Open a pull request

- Create a branch from `main` and keep each pull request focused on one change.
- Describe the problem and solution, including steps to reproduce or verify the change where relevant.
- If the pull request fixes an issue, add `Closes #<issue-number>` to its description so GitHub closes the issue when the pull request is merged into the default branch. If it is only related, link the issue without a closing keyword.
- List the validation commands you ran and their results.
- For visual changes, include before-and-after screenshots when useful.
- Do not include generated files, installed dependencies, credentials, or personal data.

Contributions intentionally submitted for inclusion in the project are made available under the terms of the [Apache License 2.0](LICENSE), unless you explicitly state otherwise or have a separate agreement with the project.
