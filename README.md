<div align="center">
  <img src="public/logo.svg" alt="Nexus Logo" width="100" />
  <h1>Nexus</h1>
  <p><strong>A secure, decentralized, open-source password manager.</strong></p>

  <blockquote>
    <p><strong>“O give thanks unto the LORD; for he is good: for his mercy endureth for ever.”</strong></p>
    <p>— Psalm 136:1</p>
  </blockquote>

  <p>
    <img src="https://img.shields.io/badge/React-19.2.5-blue?style=flat-square&amp;logo=react" alt="React" />
    <img src="https://img.shields.io/badge/TypeScript-Ready-blue?style=flat-square&amp;logo=typescript" alt="TypeScript" />
    <img src="https://img.shields.io/badge/TailwindCSS-4.2.4-38bdf8?style=flat-square&amp;logo=tailwindcss" alt="Tailwind CSS" />
    <img src="https://img.shields.io/badge/Tauri-2.11.1-orange?style=flat-square&amp;logo=tauri" alt="Tauri" />
    <img src="https://img.shields.io/badge/License-Apache--2.0-green?style=flat-square" alt="License" />
  </p>
</div>

---

## 📖 About the Project

**Nexus** encrypts and decrypts your password vault on your device. You choose where to store the encrypted vault, and you can use Nexus without a central Nexus server.

[Choose a storage provider](#storage-providers) for your vault. Nexus Desktop supports local folders, Git/GitHub, and SSH/SFTP. Nexus Web uses Google Drive.

Nexus began as a capstone project for the Information Systems program at IFPR Campus Palmas, Brazil.

---

## ✨ Key Features

- 🔒 **Privacy and control.** Nexus encrypts your vault locally before sending it to a remote storage provider.
- 🛡️ **Envelope encryption.** A Data Encryption Key (DEK) encrypts your credentials with AES-256-GCM. Nexus uses Argon2id to derive a Key Encryption Key (KEK) from your master password to protect the DEK.
- 🔍 **Security audit**
  - Check for breached passwords through the *Have I Been Pwned* API using *k-anonymity*.
  - Identify weak passwords with `zxcvbn` and find reused passwords.
  - Get renewal reminders for passwords older than 90 days.
- ⚙️ **Password generator.** Choose the length and specify which characters or symbols to include or exclude.
- 📁 **Folders.** Organize your credentials into custom folders.
- ⏱️ **Autosave.** Choose how often Nexus saves your changes.

---

## Storage providers

| Provider | Platform | Where the encrypted vault lives | What you need |
| --- | --- | --- | --- |
| [Local](#local) | Desktop | A folder on your computer | Read and write access to the folder |
| [Git/GitHub](#git-and-github) | Desktop | A GitHub repository | A GitHub account with read and write access to the repository |
| [SSH/SFTP](#ssh-and-sftp-on-desktop) | Desktop | A remote folder | An SSH account, SFTP access, and permission to write to the folder |
| [Google Drive](#google-drive) | Web | The app’s private `appDataFolder` in Google Drive | A Google account and authorization for Nexus |

Your provider controls access to the encrypted file. Your Nexus master password unlocks its contents.

### Local

Choose **Local** to keep your vault on one computer without a hosting account or network connection.

1. Open Nexus Desktop and select **Local**.
2. Choose a folder where you can read and write files. To reopen an existing vault, choose the folder that contains it.
3. Create a vault or unlock the existing one with your master password.

Local storage does not sync changes to other devices. Keep an encrypted backup on a separate device in case you lose access to the computer.

### Git and GitHub

Choose **Git** to sync your encrypted vault through a GitHub repository and keep a history of changes.

1. Create a private GitHub repository or choose an existing one that you can read and write to.
2. Select **Git** in Nexus Desktop and follow the prompts to connect to GitHub.
3. Specify the repository that should hold your vault. On another computer, connect to the same repository to access the same vault.
4. Create or unlock your vault. Let synchronization finish before editing it on another device.

Git history can retain older encrypted versions of the vault. Limit repository access and keep tokens and private keys out of the repository.

### Google Drive

Choose **Google Drive** to access your vault from Nexus Web.

1. Open Nexus Web and select **Google Drive**.
2. Sign in with the Google account you want to use and authorize Nexus.
3. Create a vault or unlock your existing one. Use the same Google account when opening Nexus Web on another device.

Nexus uses Google Drive’s private `appDataFolder`. You do not need to create or select a folder in My Drive. If you run Nexus Web from source, [configure Google OAuth](#3-configure-google-drive-optional-web-only) first.

### SSH and SFTP on Desktop

Nexus uses SSH to authenticate to a remote server and SFTP to access your encrypted vault. The server can be another computer, a VM, or a hosted server. It needs an SSH server with SFTP enabled and an account with read and write access to the vault folder.

#### Connect to a remote folder

1. Select **SSH** in Nexus Desktop. Enter the server hostname or IP address, SSH port (usually `22`), and remote username.
2. Enter the remote folder path, or leave it blank to browse after connecting. For example, use `/home/alex/vault` on Linux or `/C:/Users/alex/Documents/vault` on Windows OpenSSH.
3. Choose an authentication method below and select **Connect**.
4. On the first connection, compare the host key fingerprint with a trusted copy from the server administrator before accepting it. Nexus records accepted host keys in `~/.ssh/known_hosts`. If a key changes unexpectedly, stop and verify the new fingerprint before continuing.
5. Select the vault folder and save your settings.

#### Authentication methods

| Method | What to enter in Nexus |
| --- | --- |
| SSH account password | Enter the remote account password. Leave the private key path and passphrase blank. |
| Private key without a passphrase | Select the local private key file. Leave both password fields blank. |
| Passphrase-protected private key | Select the local private key file and enter its passphrase. Leave the SSH account password blank. |
| SSH agent | Load the key into the running agent with `ssh-add`. Leave the private key path, password, and passphrase blank. |
| Default key files | Leave all authentication fields blank. If the agent does not authenticate, Nexus tries `~/.ssh/id_ed25519` and then `~/.ssh/id_rsa` without a passphrase. |

For key authentication, authorize the **public key** on the server for the remote account. Keep the **private key** on the client. For example, select `id_ed25519` in Nexus and install the contents of `id_ed25519.pub` on the server. An SSH agent is optional when you select a key file directly.

**Authentication order.** Selecting a private key makes it the only method Nexus tries. If the key fails, Nexus stops. With no key selected, an explicitly entered SSH password takes priority. When both fields are blank, Nexus tries the SSH agent, the default key files, and finally a saved SSH password.

**Automatic reconnection.** After a successful connection, Nexus can save the SSH password or key passphrase in the operating system’s credential manager. When reconnecting with a protected key, keep the same private key path and leave the passphrase blank to use the saved value. Other applications running under your operating system account may also be able to use keys loaded in the SSH agent.

**Saving the vault.** Nexus writes changes to a temporary file in the same remote folder, then replaces the vault using `posix-rename@openssh.com`. If the server lacks this extension, the connection can succeed but Nexus refuses to overwrite the vault. Verify that you can save and reopen a test vault before relying on a new server.

---

## 🛠️ Technologies

- **Frontend** — [React](https://react.dev/) 19 and [TypeScript](https://www.typescriptlang.org/)
- **Styling** — [Tailwind CSS](https://tailwindcss.com/) 4
- **Desktop** — [Tauri](https://tauri.app/) 2 and Rust for Windows, Linux, and macOS
- **SSH and SFTP** — [russh](https://github.com/Eugeny/russh) with the `ring` backend, [russh-sftp](https://docs.rs/russh-sftp/), and [keyring](https://docs.rs/keyring/) for operating system credential storage
- **Cryptography and Web Workers** — [Comlink](https://github.com/GoogleChromeLabs/comlink), `hash-wasm` (Argon2id), and the Web Crypto API (AES-256-GCM)
- **Icons and animations** — [Lucide React](https://lucide.dev/) and Motion

---

## 🚀 Getting Started

Install **Node.js** and **npm** (or pnpm/yarn). For Desktop, install **Rust 1.89 or later** and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform.

### 1. Clone the repository

```bash
git clone https://github.com/EliasNote/nexus.git
cd nexus
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure Google Drive (optional, Web only)

Create a `.env` file in the project root and add your Google OAuth client ID.

```env
VITE_GOOGLE_CLIENT_ID=your_client_id_here
```

### 4. Run the Web app in development mode

```bash
npm run dev
```

### 5. Run the Desktop app in development mode

```bash
npm run tauri dev
```

---

## 📂 Project Structure

```text
├── public/                # Static assets and tutorial images
├── src-tauri/             # Rust backend and Tauri configuration
└── src/
    ├── components/        # Shared components and protected routes
    ├── config/            # Local settings management (Tauri Store)
    ├── desktop/           # Custom desktop title bar
    ├── hooks/             # Storage providers and Zustand stores
    ├── pages/             # Main screens
    │   ├── Dashboard/     # Credentials, audit, generator, and settings
    │   ├── Home/          # Welcome screen and provider selection
    │   └── Manual/        # In-app documentation based on MDX
    ├── utils/             # Constants, global types, and cryptography Web Worker
    ├── App.tsx            # Main routing
    └── main.tsx           # Application entry point
```

The [provider registry](./src/hooks/providers/registry.ts) defines provider IDs, adapters, platform availability, and readiness rules. Each provider has a connection flow in [Home components](./src/pages/Home/components) and translated labels in the [locale files](./src/i18n/locales).

---

## 📌 Important Notes

- **Master password.** Nexus does not store your master password on a server. If you forget it, Nexus cannot retrieve it.
- **Recovery phrase.** If you enabled recovery, you can use your recovery phrase to regain access and set a new master password. Keep it in a safe place.
- **Backups.** Regularly export encrypted backups of your vault. A recovery phrase alone cannot restore a lost or deleted vault.

---

## 📜 License

This project's source code is distributed under the [Apache License 2.0](LICENSE).

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidance on issues, validation, and pull requests.
