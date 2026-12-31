import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const configPath = join(root, "src-tauri", "tauri.conf.json");

const args = process.argv.slice(2);
const syncOnly = args.includes("--sync-only");
const force = args.includes("--force");

const keyPathArgIndex = args.findIndex((arg) => arg === "--key-path" || arg === "-w");
const defaultKeyPath = join(homedir(), ".tauri", "nexus.key");
const keyPath =
  keyPathArgIndex !== -1 && args[keyPathArgIndex + 1]
    ? resolve(args[keyPathArgIndex + 1])
    : defaultKeyPath;
const pubKeyPath = `${keyPath}.pub`;

if (!syncOnly) {
  if (existsSync(keyPath) && !force) {
    console.log(
      `A chave privada já existe em: ${keyPath}\n` +
        `Sincronizando a chave pública existente (${pubKeyPath}) com tauri.conf.json...\n` +
        `(Use "npm run tauri:keygen -- --force" caso queira sobrescrever o par de chaves.)\n`,
    );
  } else {
    mkdirSync(dirname(keyPath), { recursive: true });
    const extraArgs = args.filter(
      (arg, idx) =>
        arg !== "--sync-only" &&
        arg !== "--force" &&
        arg !== "--key-path" &&
        arg !== "-w" &&
        (keyPathArgIndex === -1 || idx !== keyPathArgIndex + 1),
    );

    const cliArgs = ["tauri", "signer", "generate", "-w", keyPath];
    if (force) cliArgs.push("--force");
    cliArgs.push(...extraArgs);

    const result = spawnSync(process.platform === "win32" ? "npx.cmd" : "npx", cliArgs, {
      cwd: root,
      stdio: "inherit",
      shell: process.platform === "win32",
    });

    if (result.status !== 0) {
      process.exit(result.status ?? 1);
    }
  }
}

if (!existsSync(pubKeyPath)) {
  console.error(`Arquivo de chave pública não encontrado em: ${pubKeyPath}`);
  process.exit(1);
}

const pubKey = readFileSync(pubKeyPath, "utf8").trim();
if (!pubKey) {
  console.error(`A chave pública em ${pubKeyPath} está vazia.`);
  process.exit(1);
}

const config = JSON.parse(readFileSync(configPath, "utf8"));
config.plugins = config.plugins ?? {};
config.plugins.updater = config.plugins.updater ?? {
  pubkey: "",
  endpoints: ["https://github.com/EliasNote/nexus/releases/latest/download/latest.json"],
};
config.plugins.updater.pubkey = pubKey;

writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);

console.log("\nChave pública atualizada em src-tauri/tauri.conf.json!");
console.log("\nPróximos passos para habilitar atualizações automáticas nas GitHub Releases:");
console.log(`1. Copie o conteúdo do arquivo privado: ${keyPath}`);
console.log("2. No GitHub (Settings -> Secrets and variables -> Actions), crie os Secrets:");
console.log("   - TAURI_SIGNING_PRIVATE_KEY: conteúdo de nexus.key");
console.log(
  "   - TAURI_SIGNING_PRIVATE_KEY_PASSWORD: senha definida na geração (se deixou vazia, não precisa criar ou deixe vazia)",
);
console.log("3. Faça commit da alteração de pubkey em src-tauri/tauri.conf.json.");
