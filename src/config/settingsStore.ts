import { LazyStore } from "@tauri-apps/plugin-store";
import type { PersistedStorageProvider } from "@/hooks/providers/registry";
import type { SSHConfig } from "@/hooks/types";
import { invoke } from "@tauri-apps/api/core";

const store = new LazyStore("settings.json");

export type SavedSettings = {
  provider: PersistedStorageProvider;
  vaultPath?: string;
  config?: SSHConfig;
};

export async function saveSettings(
  provider: PersistedStorageProvider,
  vaultPath: string | null,
  config: SSHConfig | null,
): Promise<void> {
  const previousProvider = await store.get<SavedSettings["provider"]>("provider");
  const previousConfig = await store.get<SSHConfig>("config");
  const identityChanged = Boolean(previousConfig && config && (
    previousConfig.host.trim().toLowerCase() !== config.host.trim().toLowerCase() ||
    previousConfig.port.trim() !== config.port.trim() ||
    previousConfig.username.trim() !== config.username.trim()
  ));
  if (previousProvider === "ssh" && previousConfig && (provider !== "ssh" || identityChanged)) {
    for (const kind of ["password", "key-passphrase"]) {
      await invoke("delete_ssh_secret", {
        host: previousConfig.host,
        port: previousConfig.port,
        username: previousConfig.username,
        kind,
      });
    }
  }
  if (vaultPath) await store.set("vaultPath", vaultPath);
  await store.set("provider", provider);
  if (config) {
    const { password: _password, keyPassphrase: _keyPassphrase, ...safeConfig } = config;
    await store.set("config", safeConfig);
  }
  await store.save();
}

export async function loadSettings(): Promise<SavedSettings | null> {
  const vaultPath = await store.get<string>("vaultPath");
  const provider = await store.get<SavedSettings["provider"]>("provider");
  const config = await store.get<SSHConfig>("config");

  if (!provider) return null;

  // SSH e Google não precisam de vaultPath
  const needsVaultPath = provider === "local" || provider === "git";
  if (needsVaultPath && !vaultPath) return null;

  return {
    vaultPath: vaultPath || undefined,
    provider,
    config,
  };
}
