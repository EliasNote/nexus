import { LazyStore } from "@tauri-apps/plugin-store";
import type { PersistedStorageProvider } from "@/hooks/providers/registry";
import type { SSHConfig } from "@/hooks/types";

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
  if (vaultPath) await store.set("vaultPath", vaultPath);
  await store.set("provider", provider);
  if (config) await store.set("config", config);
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
