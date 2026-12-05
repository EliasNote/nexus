<div align="center">
  <img src="public/logo.svg" alt="Nexus Logo" width="100" />
  <h1>Nexus</h1>
  <p><strong>A secure, decentralized, open-source password manager.</strong></p>

  <blockquote>
    <p><strong>“O give thanks unto the LORD; for he is good: for his mercy endureth for ever.”</strong></p>
    <p>— Psalm 136:1</p>
  </blockquote>

  <p>
    <img src="https://img.shields.io/badge/React-19.2.5-blue?style=flat-square&logo=react" alt="React" />
    <img src="https://img.shields.io/badge/TypeScript-Ready-blue?style=flat-square&logo=typescript" alt="TypeScript" />
    <img src="https://img.shields.io/badge/TailwindCSS-4.2.4-38bdf8?style=flat-square&logo=tailwindcss" alt="Tailwind CSS" />
    <img src="https://img.shields.io/badge/Tauri-2.11.1-orange?style=flat-square&logo=tauri" alt="Tauri" />
    <img src="https://img.shields.io/badge/License-Apache--2.0-green?style=flat-square" alt="License" />
  </p>
</div>

---

## 📖 About the Project

**Nexus** is a modern password manager focused on **decentralization, privacy, and user sovereignty**. Unlike traditional centralized solutions, Nexus ensures that encryption, decryption, and storage operations take place entirely on the user's device, eliminating the need for a central server.

The project has **Web** (with Google Drive sync) and **Desktop** (with local storage and Git/GitHub repository sync) versions. It was created as a capstone project for the Information Systems program at IFPR Campus Palmas, Brazil.

---

## ✨ Key Features

<<<<<<< Updated upstream
- 🔒 **Descentralização e Privacidade:** Seus dados confidenciais nunca passam por servidores centrais. O cofre é totalmente criptografado localmente.
- 🛡️ **Criptografia de Envelope (AES-256-GCM & Argon2id):** Suas credenciais são protegidas por uma Chave de Criptografia de Dados (DEK), que por sua vez é blindada por uma Chave de Criptografia de Chave (KEK) derivada da sua senha mestra através do Argon2id.
- 🔄 **Múltiplos Provedores de Armazenamento:**
  - **Local:** Salvamento direto no sistema de arquivos do computador (versão Desktop).
  - **Git:** Sincronização automatizada via repositórios do GitHub (versão Desktop).
  - **Google Drive:** Integração segura utilizando o espaço `appDataFolder` (versão Web).
- 🔍 **Auditoria de Segurança:** Módulo integrado para análise do cofre identificando:
  - Senhas vazadas (consultadas de forma segura via API do _Have I Been Pwned_ utilizando _k-anonymity_).
  - Senhas fracas (avaliadas via `zxcvbn`).
  - Senhas reutilizadas.
  - Alertas de renovação preventiva (senhas com mais de 90 dias).
- ⚙️ **Gerador de Senhas Personalizável:** Ferramenta avançada para criação de senhas fortes com regras granulares (comprimento, inclusão/exclusão de caracteres, símbolos, etc.).
- 📁 **Gestão por Diretórios:** Organização das credenciais em pastas/diretórios customizáveis.
- ⏱️ **Salvamento Automático Configurável:** Intervalos customizáveis de autosave para garantir que suas alterações não se percam.
- 🌐 **Interface multilíngue:** Disponível em português e inglês, com seleção de idioma na tela inicial e nas configurações.
=======
- 🔒 **Decentralization and Privacy:** Your confidential data never passes through central servers. The vault is encrypted entirely on your device.
- 🛡️ **Envelope Encryption (AES-256-GCM & Argon2id):** Your credentials are protected by a Data Encryption Key (DEK), which is itself protected by a Key Encryption Key (KEK) derived from your master password using Argon2id.
- 🔄 **Multiple Storage Providers:**
  - **Local:** Save directly to your computer's file system (Desktop version).
  - **Git:** Automated sync through GitHub repositories (Desktop version).
  - **Google Drive:** Secure integration using the `appDataFolder` space (Web version).
- 🔍 **Security Audit:** An integrated vault analysis module identifies:
  - Breached passwords (checked securely through the _Have I Been Pwned_ API using _k-anonymity_).
  - Weak passwords (evaluated with `zxcvbn`).
  - Reused passwords.
  - Preventive renewal reminders for passwords older than 90 days.
- ⚙️ **Customizable Password Generator:** Create strong passwords with granular options, including length and character or symbol inclusion and exclusion.
- 📁 **Folder Organization:** Organize credentials into customizable folders.
- ⏱️ **Configurable Autosave:** Set autosave intervals to help ensure your changes are not lost.
>>>>>>> Stashed changes

---

## 🛠️ Technologies

The project is built with a modern, high-performance technology stack:

- **Frontend:** [React](https://react.dev/) (v19) + [TypeScript](https://www.typescriptlang.org/)
- **Styling:** [Tailwind CSS](https://tailwindcss.com/) (v4)
- **Desktop wrapper:** [Tauri](https://tauri.app/) (v2) for native cross-platform packages (Windows, Linux, macOS).
- **Cryptography & Web Workers:** Isolated background execution through [Comlink](https://github.com/GoogleChromeLabs/comlink), `hash-wasm` (Argon2id), and the native `Web Crypto API` (AES-256-GCM).
- **Icons & animations:** [Lucide React](https://lucide.dev/) and Motion.

---

## 🚀 Getting Started

Make sure **Node.js** and **npm** (or pnpm/yarn) are installed. For the desktop version, also install the official [Tauri CLI prerequisites](https://v2.tauri.app/start/prerequisites/).

### 1. Clone the repository

```bash
git clone https://github.com/EliasNote/nexus.git
cd nexus
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables (optional; Google Drive)

To use Google Drive integration in the web version, create a `.env` file in the project root and add your Google OAuth client ID:

```env
VITE_GOOGLE_CLIENT_ID=your_client_id_here
```

### 4. Run in development mode (Web)

```bash
npm run dev
```

### 5. Run in development mode (Desktop via Tauri)

```bash
npm run tauri dev
```

---

## 📂 Project Structure

```text
├── public/                # Static assets and tutorial images
└── src/
<<<<<<< Updated upstream
    ├── components/        # Componentes globais (Loading, Rotas protegidas)
    ├── config/            # Gerenciamento de configurações locais (Tauri Store)
    ├── desktop/           # Barra de título customizada para aplicações desktop
    ├── hooks/             # Providers de armazenamento (Git, Google Drive, Local) e Stores (Zustand)
    ├── i18n/              # Traduções da interface (pt-BR e en-US)
    ├── pages/             # Telas principais (Home, Dashboard, Manual)
    │   ├── Dashboard/     # Gestão de credenciais, Auditoria, Gerador e Configurações
    │   ├── Home/          # Tela de boas-vindas e seleção de provedores
    │   └── Manual/        # Documentação interna baseada em MDX
    ├── utils/             # Constantes, tipos globais e Web Worker de criptografia
    ├── App.tsx            # Roteamento principal
    └── main.tsx           # Ponto de entrada da aplicação
=======
    ├── components/        # Global components (loading, protected routes)
    ├── config/            # Local settings management (Tauri Store)
    ├── desktop/           # Custom title bar for desktop applications
    ├── hooks/             # Storage providers (Git, Google Drive, Local) and stores (Zustand)
    ├── pages/             # Main screens (Home, Dashboard, Manual)
    │   ├── Dashboard/     # Credential management, audit, generator, and settings
    │   ├── Home/          # Welcome screen and provider selection
    │   └── Manual/        # Internal documentation based on MDX
    ├── utils/             # Constants, global types, and cryptography Web Worker
    ├── App.tsx            # Main routing
    └── main.tsx           # Application entry point
>>>>>>> Stashed changes
```

Os textos da interface usam `i18next` e `react-i18next`. Ao adicionar ou alterar um texto traduzível, mantenha as chaves correspondentes em `src/i18n/locales/pt-BR.json` e `src/i18n/locales/en-US.json`.

---

## 📌 Important Notes

- **Master password:** Nexus uses a decentralized, _zero-knowledge_ architecture, so **no server stores your master password**. If you lose it, **it cannot be recovered**, and the vault cannot be restored without a valid backup.
- **Backups:** Use the export feature in settings to periodically create secure backups of your encrypted vault.

---

## 📜 License

This project's source code is distributed under the [Apache License 2.0](LICENSE).

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidance on issues, validation, and pull requests.
